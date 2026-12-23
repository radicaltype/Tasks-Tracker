package app.tasktracker.widget;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * What the home-screen widgets show, kept on the device.
 *
 * The app writes a list of active tasks here every time its task list changes
 * (see TaskWidgetPlugin). Widgets read it, so they work while the app is closed.
 * Tasks ticked off on a widget wait in a queue until the app has handled them.
 */
public final class WidgetStore {

    private static final String PREFS = "task_widget";
    private static final String KEY_TASKS = "tasks";
    private static final String KEY_UID = "uid";
    private static final String KEY_PROJECT = "projectId";
    private static final String KEY_DATABASE = "databaseId";
    private static final String KEY_PENDING = "pendingCompleted";

    private WidgetStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** One active task as shown on a widget. */
    public static final class WidgetTask {
        public final String id;
        public final String title;
        public final long dueMillis; // 0 = no due date
        public final boolean hasTime;
        public final String priority;
        public final String category;
        public final boolean recurring;

        WidgetTask(JSONObject o) {
            id = o.optString("id", "");
            title = o.optString("title", "");
            dueMillis = o.optLong("dueMillis", 0L);
            hasTime = o.optBoolean("hasTime", false);
            priority = o.optString("priority", "");
            category = o.optString("category", "");
            recurring = o.optBoolean("recurring", false);
        }
    }

    public static synchronized void saveSnapshot(Context context, String uid, String projectId,
                                                 String databaseId, String tasksJson) {
        prefs(context).edit()
                .putString(KEY_UID, uid)
                .putString(KEY_PROJECT, projectId)
                .putString(KEY_DATABASE, databaseId)
                .putString(KEY_TASKS, tasksJson)
                .apply();
    }

    /**
     * Signed out: forget the tasks, the widgets then ask to sign in.
     * Ticks not yet handed to the app are kept so none are lost.
     */
    public static synchronized void clear(Context context) {
        prefs(context).edit()
                .remove(KEY_TASKS)
                .remove(KEY_UID)
                .remove(KEY_PROJECT)
                .remove(KEY_DATABASE)
                .apply();
    }

    public static String uid(Context context) {
        return prefs(context).getString(KEY_UID, null);
    }

    public static String projectId(Context context) {
        return prefs(context).getString(KEY_PROJECT, null);
    }

    public static String databaseId(Context context) {
        return prefs(context).getString(KEY_DATABASE, null);
    }

    public static boolean isSignedIn(Context context) {
        String uid = uid(context);
        return uid != null && !uid.isEmpty();
    }

    /** Active tasks to show, minus any just ticked off on a widget. */
    public static synchronized java.util.List<WidgetTask> activeTasks(Context context) {
        java.util.List<WidgetTask> out = new java.util.ArrayList<>();
        Set<String> pending = pendingIds(context);
        try {
            JSONArray arr = new JSONArray(prefs(context).getString(KEY_TASKS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                WidgetTask t = new WidgetTask(o);
                if (t.id.isEmpty() || pending.contains(t.id)) continue;
                out.add(t);
            }
        } catch (JSONException ignored) {
            // Bad data: show nothing rather than crash the widget
        }
        return out;
    }

    /** Remember a task ticked off on a widget until the app takes it. */
    public static synchronized void addPendingCompleted(Context context, String taskId, String completedAt) {
        JSONArray arr = pendingArray(context);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && taskId.equals(o.optString("id"))) return;
        }
        try {
            JSONObject o = new JSONObject();
            o.put("id", taskId);
            o.put("completedAt", completedAt);
            o.put("saved", false);
            arr.put(o);
        } catch (JSONException ignored) {
            return;
        }
        prefs(context).edit().putString(KEY_PENDING, arr.toString()).apply();
    }

    /** Notes that the completion already reached the cloud database. */
    public static synchronized void markPendingSaved(Context context, String taskId) {
        JSONArray arr = pendingArray(context);
        boolean changed = false;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && taskId.equals(o.optString("id"))) {
                try {
                    o.put("saved", true);
                    changed = true;
                } catch (JSONException ignored) {}
            }
        }
        if (changed) prefs(context).edit().putString(KEY_PENDING, arr.toString()).apply();
    }

    /** Hands the queue to the app and empties it. */
    public static synchronized JSONArray takePendingCompleted(Context context) {
        JSONArray arr = pendingArray(context);
        prefs(context).edit().remove(KEY_PENDING).apply();
        return arr;
    }

    private static JSONArray pendingArray(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY_PENDING, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static Set<String> pendingIds(Context context) {
        Set<String> ids = new HashSet<>();
        JSONArray arr = pendingArray(context);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null) ids.add(o.optString("id"));
        }
        return ids;
    }
}

package app.tasktracker;

import android.content.Intent;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import app.tasktracker.widget.WidgetIntents;
import app.tasktracker.widget.WidgetStore;
import app.tasktracker.widget.WidgetUpdater;

/**
 * Link between the app's web code and the home-screen widgets.
 *
 * - updateTasks({ uid, projectId, databaseId, tasks }) saves the active tasks the
 *   widgets show and redraws them. The app calls it whenever its tasks change.
 * - clear() forgets them (signed out).
 * - takeCompleted() returns tasks ticked off on a widget and empties that list.
 * - getLaunchAction() returns what a widget tap asked the app to show
 *   ({ action: 'add' | 'task' | 'open', taskId }), once.
 * Events: "widgetLaunch" (same shape) and "widgetCompleted" while the app runs.
 */
@CapacitorPlugin(name = "TaskWidget")
public class TaskWidgetPlugin extends Plugin {

    private static TaskWidgetPlugin instance;
    private static JSObject pendingLaunch;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }

    @PluginMethod
    public void updateTasks(PluginCall call) {
        String uid = call.getString("uid", "");
        JSArray tasks = call.getArray("tasks", new JSArray());
        WidgetStore.saveSnapshot(getContext(), uid,
                call.getString("projectId", ""),
                call.getString("databaseId", ""),
                tasks.toString());
        WidgetUpdater.refreshAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        WidgetStore.clear(getContext());
        WidgetUpdater.refreshAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void takeCompleted(PluginCall call) {
        JSONArray items = WidgetStore.takePendingCompleted(getContext());
        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }

    @PluginMethod
    public void getLaunchAction(PluginCall call) {
        JSObject ret;
        synchronized (TaskWidgetPlugin.class) {
            ret = pendingLaunch != null ? pendingLaunch : new JSObject();
            pendingLaunch = null;
        }
        call.resolve(ret);
    }

    /** Called by MainActivity with each intent that starts or reopens it. */
    public static void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        String launch = intent.getStringExtra(WidgetIntents.EXTRA_LAUNCH);
        if (launch == null) return;
        String taskId = intent.getStringExtra(WidgetIntents.EXTRA_TASK_ID);
        // Handle each tap once, even if Android hands the same intent back later
        intent.removeExtra(WidgetIntents.EXTRA_LAUNCH);
        intent.removeExtra(WidgetIntents.EXTRA_TASK_ID);

        JSObject data = new JSObject();
        data.put("action", launch);
        if (taskId != null) data.put("taskId", taskId);

        TaskWidgetPlugin p = instance;
        if (p != null && p.hasListeners("widgetLaunch")) {
            p.notifyListeners("widgetLaunch", data);
        } else {
            synchronized (TaskWidgetPlugin.class) {
                pendingLaunch = data;
            }
        }
    }

    /** Tells the running app that a widget ticked a task off. */
    public static void notifyWidgetCompleted() {
        TaskWidgetPlugin p = instance;
        if (p != null) p.notifyListeners("widgetCompleted", new JSObject());
    }
}

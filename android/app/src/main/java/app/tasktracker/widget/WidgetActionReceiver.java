package app.tasktracker.widget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

import app.tasktracker.TaskWidgetPlugin;

/**
 * Marks a task done from the widget.
 *  1. Takes it off the widget right away and queues it for the app.
 *  2. Saves "done" to the cloud database now, when the phone's Google sign-in
 *     is available, so other devices see it without opening the app.
 *  3. When the app next opens it finishes the job the normal way (next copy of
 *     a repeating task, Google Tasks sync).
 */
public class WidgetActionReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !WidgetIntents.ACTION_COMPLETE.equals(intent.getAction())) return;
        final String taskId = intent.getStringExtra(WidgetIntents.EXTRA_TASK_ID);
        if (taskId == null || taskId.isEmpty()) return;

        final Context app = context.getApplicationContext();
        final String completedAt = isoNow();
        WidgetStore.addPendingCompleted(app, taskId, completedAt);
        WidgetUpdater.refreshAll(app);
        TaskWidgetPlugin.notifyWidgetCompleted();

        final PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                if (FirestoreRest.markCompleted(app, taskId, completedAt)) {
                    WidgetStore.markPendingSaved(app, taskId);
                }
            } finally {
                pending.finish();
            }
        }, "widget-complete").start();
    }

    /** Same shape as JavaScript's toISOString(), which the app stores. */
    static String isoNow() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date());
    }
}

package app.tasktracker.widget;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import app.tasktracker.MainActivity;

/** The intents behind widget taps. */
public final class WidgetIntents {

    /** Extra on MainActivity's intent: what the widget asked the app to show. */
    public static final String EXTRA_LAUNCH = "app.tasktracker.widget.LAUNCH";
    public static final String EXTRA_TASK_ID = "app.tasktracker.widget.TASK_ID";
    public static final String LAUNCH_ADD = "add";
    public static final String LAUNCH_TASK = "task";
    public static final String LAUNCH_OPEN = "open";

    /** Extras on a list row's fill-in intent. */
    static final String EXTRA_ROW_ACTION = "app.tasktracker.widget.ROW_ACTION";
    static final String ROW_COMPLETE = "complete";
    static final String ROW_OPEN = "open";

    static final String ACTION_COMPLETE = "app.tasktracker.widget.COMPLETE_TASK";

    private WidgetIntents() {}

    static Intent appIntent(Context context, String launch, String taskId) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(EXTRA_LAUNCH, launch);
        if (taskId != null) intent.putExtra(EXTRA_TASK_ID, taskId);
        return intent;
    }

    /** Opens the app (on the add screen, or just the list). */
    static PendingIntent openApp(Context context, String launch, int requestCode) {
        Intent intent = appIntent(context, launch, null);
        // Different data per kind so the PendingIntents don't replace each other
        intent.setData(android.net.Uri.parse("tasktracker://widget/" + launch));
        return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Template for list rows; each row fills in its own action and task id. */
    static PendingIntent rowTemplate(Context context) {
        Intent intent = new Intent(context, WidgetActionActivity.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Must be mutable so each row's fill-in extras can be added
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getActivity(context, 300, intent, flags);
    }
}

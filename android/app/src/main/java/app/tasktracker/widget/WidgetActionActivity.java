package app.tasktracker.widget;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Invisible stop for taps on a task row in the "Tasks" widget.
 * A tick hands the task to WidgetActionReceiver and closes at once, so the
 * home screen stays in view. A tap on the task opens it in the app.
 */
public class WidgetActionActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        String action = in != null ? in.getStringExtra(WidgetIntents.EXTRA_ROW_ACTION) : null;
        String taskId = in != null ? in.getStringExtra(WidgetIntents.EXTRA_TASK_ID) : null;

        if (taskId != null && WidgetIntents.ROW_COMPLETE.equals(action)) {
            Intent done = new Intent(this, WidgetActionReceiver.class);
            done.setAction(WidgetIntents.ACTION_COMPLETE);
            done.putExtra(WidgetIntents.EXTRA_TASK_ID, taskId);
            sendBroadcast(done);
        } else if (taskId != null) {
            startActivity(WidgetIntents.appIntent(this, WidgetIntents.LAUNCH_TASK, taskId));
        } else {
            startActivity(WidgetIntents.appIntent(this, WidgetIntents.LAUNCH_OPEN, null));
        }
        finish();
        overridePendingTransition(0, 0);
    }
}

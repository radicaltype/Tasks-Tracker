package app.tasktracker.widget;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;

/** Redraws every Tasks Tracker widget on the home screen. */
public final class WidgetUpdater {

    private WidgetUpdater() {}

    public static void refreshAll(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(app);
        if (manager == null) return;

        int[] listIds = manager.getAppWidgetIds(new ComponentName(app, TaskListWidgetProvider.class));
        if (listIds != null && listIds.length > 0) {
            TaskListWidgetProvider.updateWidgets(app, manager, listIds);
        }
        int[] quickIds = manager.getAppWidgetIds(new ComponentName(app, QuickAddWidgetProvider.class));
        if (quickIds != null && quickIds.length > 0) {
            QuickAddWidgetProvider.updateWidgets(app, manager, quickIds);
        }
    }
}

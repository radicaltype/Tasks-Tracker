package app.tasktracker.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;
import android.widget.RemoteViews;

import app.tasktracker.R;

/** Small "New task" widget: one tap opens the add-task screen. */
public class QuickAddWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        updateWidgets(context, manager, appWidgetIds);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager,
                                          int appWidgetId, Bundle newOptions) {
        updateWidgets(context, manager, new int[]{appWidgetId});
    }

    static void updateWidgets(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        String summary = WidgetStore.isSignedIn(context)
                ? WidgetFormat.summary(context, WidgetStore.activeTasks(context))
                : context.getString(R.string.widget_sign_in_short);

        for (int id : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_add);
            views.setTextViewText(R.id.quick_summary, summary);
            views.setOnClickPendingIntent(R.id.quick_root,
                    WidgetIntents.openApp(context, WidgetIntents.LAUNCH_ADD, 200));
            manager.updateAppWidget(id, views);
        }
    }
}

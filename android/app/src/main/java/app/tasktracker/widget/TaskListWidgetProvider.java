package app.tasktracker.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import java.util.List;

import app.tasktracker.R;

/**
 * "Tasks" widget: active tasks with a circle to tick each one off,
 * a tap on a task to open it, and a + button to add a task.
 */
public class TaskListWidgetProvider extends AppWidgetProvider {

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
        boolean signedIn = WidgetStore.isSignedIn(context);
        List<WidgetStore.WidgetTask> tasks = WidgetStore.activeTasks(context);

        for (int id : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_task_list);

            views.setTextViewText(R.id.widget_subtitle, signedIn
                    ? WidgetFormat.summary(context, tasks)
                    : context.getString(R.string.widget_sign_in_short));

            views.setOnClickPendingIntent(R.id.widget_header,
                    WidgetIntents.openApp(context, WidgetIntents.LAUNCH_OPEN, 100));
            views.setOnClickPendingIntent(R.id.widget_add,
                    WidgetIntents.openApp(context, WidgetIntents.LAUNCH_ADD, 101));
            views.setOnClickPendingIntent(R.id.widget_empty,
                    WidgetIntents.openApp(context, signedIn ? WidgetIntents.LAUNCH_ADD : WidgetIntents.LAUNCH_OPEN, 102));

            views.setTextViewText(R.id.widget_empty_title, context.getString(
                    signedIn ? R.string.widget_empty_title : R.string.widget_signed_out_title));
            views.setTextViewText(R.id.widget_empty_text, context.getString(
                    signedIn ? R.string.widget_empty_text : R.string.widget_signed_out_text));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Android 12+: hand the rows over directly
                RemoteViews.RemoteCollectionItems.Builder items =
                        new RemoteViews.RemoteCollectionItems.Builder()
                                .setHasStableIds(true)
                                .setViewTypeCount(1);
                if (signedIn) {
                    for (WidgetStore.WidgetTask t : tasks) {
                        items.addItem(t.id.hashCode(), TaskListWidgetService.buildRow(context, t));
                    }
                }
                views.setRemoteAdapter(R.id.widget_list, items.build());
            } else {
                // Older Android: rows come from TaskListWidgetService
                Intent svc = new Intent(context, TaskListWidgetService.class);
                svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
                svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
                setServiceAdapter(views, svc);
            }
            views.setEmptyView(R.id.widget_list, R.id.widget_empty);
            views.setPendingIntentTemplate(R.id.widget_list, WidgetIntents.rowTemplate(context));

            // Hide the list outright when signed out so only the sign-in note shows
            views.setViewVisibility(R.id.widget_list, signedIn ? View.VISIBLE : View.GONE);
            if (!signedIn) views.setViewVisibility(R.id.widget_empty, View.VISIBLE);

            manager.updateAppWidget(id, views);
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            notifyServiceDataChanged(manager, appWidgetIds);
        }
    }

    @SuppressWarnings("deprecation")
    private static void setServiceAdapter(RemoteViews views, Intent svc) {
        views.setRemoteAdapter(R.id.widget_list, svc);
    }

    @SuppressWarnings("deprecation")
    private static void notifyServiceDataChanged(AppWidgetManager manager, int[] ids) {
        manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }
}

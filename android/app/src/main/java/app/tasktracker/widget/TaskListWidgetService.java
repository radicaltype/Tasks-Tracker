package app.tasktracker.widget;

import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.util.ArrayList;
import java.util.List;

import app.tasktracker.R;

/** Supplies the rows of the "Tasks" widget's list. */
public class TaskListWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    /** One task row: tick circle, title, due date and category, priority dot. */
    static RemoteViews buildRow(Context context, WidgetStore.WidgetTask t) {
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_task_item);

        row.setTextViewText(R.id.item_title, t.title);

        String meta = WidgetFormat.metaLine(context, t);
        boolean overdue = WidgetFormat.isOverdue(t);
        row.setTextViewText(R.id.item_meta, meta);
        row.setTextViewText(R.id.item_meta_overdue, meta);
        row.setViewVisibility(R.id.item_meta, !meta.isEmpty() && !overdue ? View.VISIBLE : View.GONE);
        row.setViewVisibility(R.id.item_meta_overdue, !meta.isEmpty() && overdue ? View.VISIBLE : View.GONE);

        row.setViewVisibility(R.id.item_repeat, t.recurring ? View.VISIBLE : View.GONE);

        if ("High".equals(t.priority)) {
            row.setImageViewResource(R.id.item_priority, R.drawable.widget_dot_high);
            row.setViewVisibility(R.id.item_priority, View.VISIBLE);
        } else if ("Medium".equals(t.priority)) {
            row.setImageViewResource(R.id.item_priority, R.drawable.widget_dot_medium);
            row.setViewVisibility(R.id.item_priority, View.VISIBLE);
        } else {
            row.setViewVisibility(R.id.item_priority, View.GONE);
        }

        row.setContentDescription(R.id.item_check,
                context.getString(R.string.widget_mark_done, t.title));

        Intent done = new Intent();
        done.putExtra(WidgetIntents.EXTRA_ROW_ACTION, WidgetIntents.ROW_COMPLETE);
        done.putExtra(WidgetIntents.EXTRA_TASK_ID, t.id);
        row.setOnClickFillInIntent(R.id.item_check, done);

        Intent open = new Intent();
        open.putExtra(WidgetIntents.EXTRA_ROW_ACTION, WidgetIntents.ROW_OPEN);
        open.putExtra(WidgetIntents.EXTRA_TASK_ID, t.id);
        row.setOnClickFillInIntent(R.id.item_root, open);

        return row;
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private List<WidgetStore.WidgetTask> tasks = new ArrayList<>();

        Factory(Context context) {
            this.context = context;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            tasks = WidgetStore.isSignedIn(context)
                    ? WidgetStore.activeTasks(context)
                    : new ArrayList<WidgetStore.WidgetTask>();
        }

        @Override public void onDestroy() { tasks.clear(); }

        @Override public int getCount() { return tasks.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= tasks.size()) {
                return new RemoteViews(context.getPackageName(), R.layout.widget_task_item);
            }
            return buildRow(context, tasks.get(position));
        }

        @Override public RemoteViews getLoadingView() { return null; }

        @Override public int getViewTypeCount() { return 1; }

        @Override
        public long getItemId(int position) {
            if (position < 0 || position >= tasks.size()) return position;
            return tasks.get(position).id.hashCode();
        }

        @Override public boolean hasStableIds() { return true; }
    }
}

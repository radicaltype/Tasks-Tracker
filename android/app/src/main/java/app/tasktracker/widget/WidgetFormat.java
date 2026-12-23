package app.tasktracker.widget;

import android.content.Context;
import android.text.format.DateFormat;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import app.tasktracker.R;

/** Due-date wording for the widgets, worked out fresh each time they redraw. */
final class WidgetFormat {

    private WidgetFormat() {}

    /** Whole days from today to the due day (negative = past). */
    static int daysFromToday(long dueMillis) {
        Calendar today = Calendar.getInstance();
        startOfDay(today);
        Calendar due = Calendar.getInstance();
        due.setTimeInMillis(dueMillis);
        startOfDay(due);
        long diff = due.getTimeInMillis() - today.getTimeInMillis();
        return (int) Math.round(diff / 86400000.0);
    }

    static boolean isOverdue(WidgetStore.WidgetTask t) {
        if (t.dueMillis <= 0) return false;
        if (t.hasTime) return t.dueMillis < System.currentTimeMillis();
        return daysFromToday(t.dueMillis) < 0;
    }

    static boolean isDueToday(WidgetStore.WidgetTask t) {
        return t.dueMillis > 0 && daysFromToday(t.dueMillis) == 0;
    }

    /** e.g. "Today, 3:00 PM", "Tomorrow", "Fri", "Jan 5", "Overdue, Dec 20". */
    static String dueLabel(Context context, WidgetStore.WidgetTask t) {
        if (t.dueMillis <= 0) return "";
        Date date = new Date(t.dueMillis);
        int days = daysFromToday(t.dueMillis);
        String day;
        if (days == 0) {
            day = context.getString(R.string.widget_today);
        } else if (days == 1) {
            day = context.getString(R.string.widget_tomorrow);
        } else if (days == -1) {
            day = context.getString(R.string.widget_yesterday);
        } else if (days > 1 && days < 7) {
            day = new SimpleDateFormat("EEE", Locale.getDefault()).format(date);
        } else {
            day = new SimpleDateFormat(
                    DateFormat.getBestDateTimePattern(Locale.getDefault(), "MMMd"),
                    Locale.getDefault()).format(date);
        }
        String label = day;
        if (t.hasTime) {
            label = day + ", " + DateFormat.getTimeFormat(context).format(date);
        }
        if (isOverdue(t) && days < -1) {
            label = context.getString(R.string.widget_overdue_prefix, label);
        }
        return label;
    }

    /** "Today, 3:00 PM · Work" style second line of a task row. */
    static String metaLine(Context context, WidgetStore.WidgetTask t) {
        String due = dueLabel(context, t);
        String cat = t.category == null ? "" : t.category.trim();
        if (!due.isEmpty() && !cat.isEmpty()) return due + " · " + cat;
        if (!due.isEmpty()) return due;
        return cat;
    }

    /** "5 active · 2 due today" for widget headers. */
    static String summary(Context context, List<WidgetStore.WidgetTask> tasks) {
        int today = 0;
        int overdue = 0;
        for (WidgetStore.WidgetTask t : tasks) {
            if (isOverdue(t)) overdue++;
            else if (isDueToday(t)) today++;
        }
        String s = context.getResources().getQuantityString(
                R.plurals.widget_active_count, tasks.size(), tasks.size());
        if (overdue > 0) s += " · " + context.getString(R.string.widget_overdue_count, overdue);
        if (today > 0) s += " · " + context.getString(R.string.widget_due_today_count, today);
        return s;
    }

    private static void startOfDay(Calendar c) {
        c.set(Calendar.HOUR_OF_DAY, 0);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
    }
}

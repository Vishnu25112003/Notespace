package com.notespace.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Notifies when a task is due, and some minutes before, also while the app is closed.
 *
 * The page hands over every coming time (src/reminders.js). They are kept here as [day, moment on the wall clock], with
 * one alarm set for the earliest. Each time something wakes this up, it notifies of what became due since the last time
 * and sets the next alarm. Answers given in a notification count here at once, and wait for the page to store them.
 */
@CapacitorPlugin(name = "Reminders", permissions = @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }))
public class Reminders extends Plugin {

    private static final String CHANNEL = "tasks";
    private static final String DONE = "com.notespace.app.DONE", LATER = "com.notespace.app.LATER";
    private static final long MINUTE = 60_000;
    private static final int LATER_MINUTES = 10;

    private static Reminders live; // while the app is open

    // ── The page ──

    @Override
    public void load() {
        live = this;
        Context context = getContext();
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Task reminders", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("When a task is due, and shortly before");
        channel.enableVibration(true);
        manager(context).createNotificationChannel(channel);
    }

    @Override
    protected void handleOnDestroy() {
        if (live == this) live = null;
    }

    @PluginMethod
    public void set(PluginCall call) {
        try {
            JSArray tasks = call.getArray("tasks", new JSArray());
            boolean more;
            synchronized (Reminders.class) {
                check(getContext()); // what is due now still belongs to the old list
                JSONArray old = read(getContext(), "answers"), left = new JSONArray();
                for (int i = call.getInt("answered", 0); i < old.length(); i++) left.put(old.get(i));
                more = left.length() > 0;
                prefs(getContext()).edit().putString("tasks", tasks.toString()).putString("answers", left.toString()).apply();
                removeOutdated(getContext(), tasks);
                check(getContext());
            }
            call.resolve();
            if (more) notifyListeners("answered", new JSObject()); // answered while the page was making this list
        } catch (JSONException e) {
            call.reject("The reminders could not be set", e);
        }
    }

    @PluginMethod
    public void answers(PluginCall call) {
        synchronized (Reminders.class) {
            call.resolve(new JSObject().put("answers", read(getContext(), "answers")));
        }
    }

    /** Signing out: nothing of it stays. */
    @PluginMethod
    public void clear(PluginCall call) {
        synchronized (Reminders.class) {
            prefs(getContext()).edit().clear().apply();
            getContext().getSystemService(AlarmManager.class).cancel(alarm(getContext()));
            manager(getContext()).cancelAll();
        }
        call.resolve();
    }

    /** The task whose notification opened the app, once. */
    @PluginMethod
    public void opened(PluginCall call) {
        Intent intent = getActivity().getIntent();
        JSObject task = new JSObject();
        // Opened again from the list of recent apps, Android repeats the old intent
        if (intent != null && intent.hasExtra("task") && (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
            task.put("id", intent.getStringExtra("task"));
            if (intent.hasExtra("day")) task.put("day", intent.getStringExtra("day"));
            intent.removeExtra("task");
        }
        call.resolve(task);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (!intent.hasExtra("task")) return;
        getActivity().setIntent(intent);
        notifyListeners("opened", new JSObject());
    }

    @PluginMethod
    public void status(PluginCall call) {
        NotificationChannel channel = manager(getContext()).getNotificationChannel(CHANNEL);
        boolean on = manager(getContext()).areNotificationsEnabled() && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
        call.resolve(new JSObject().put("notifications", on).put("exact", exact(getContext())));
    }

    /** Android's own question if it may still be asked, otherwise the place in the settings. */
    @PluginMethod
    public void allowNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PermissionState state = getPermissionState("notifications");
            if (state != PermissionState.GRANTED && state != PermissionState.DENIED) {
                requestPermissionForAlias("notifications", call, "asked");
                return;
            }
        }
        getActivity().startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()));
        call.resolve();
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void allowExact(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getActivity().startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName())));
        }
        call.resolve();
    }

    // ── Alarms ──

    /** The alarm itself, the buttons in a notification, and what makes Android forget or shift alarms. */
    public static class Alarm extends BroadcastReceiver {

        @Override
        public void onReceive(Context context, Intent intent) {
            boolean answer = DONE.equals(intent.getAction()) || LATER.equals(intent.getAction());
            synchronized (Reminders.class) {
                if (answer) answer(context, intent);
                check(context);
            }
            if (answer && live != null) live.notifyListeners("answered", new JSObject());
        }
    }

    // Notifies of what became due since the last check, and sets the alarm for what comes next
    private static void check(Context context) {
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        long last = Math.min(prefs(context).getLong("last", now), now); // the clock can be set back
        JSONArray tasks = read(context, "tasks");
        for (int i = 0; i < tasks.length(); i++) {
            try {
                JSONObject task = tasks.getJSONObject(i);
                JSONArray times = task.getJSONArray("times"), due = null;
                long before = task.optInt("before") * MINUTE, dueAt = 0;
                for (int t = 0; t < times.length(); t++) {
                    long at = millis(times.getJSONArray(t).getString(1)), soon = at - before;
                    // After a time without the phone only the latest one of a task
                    if (((at > last && at <= now) || (soon > last && soon <= now)) && at > dueAt) {
                        due = times.getJSONArray(t);
                        dueAt = at;
                    }
                    if (soon > now) next = Math.min(next, soon);
                    else if (at > now) next = Math.min(next, at);
                }
                if (due != null) show(context, task, due, dueAt, now);
            } catch (JSONException | RuntimeException e) {
                android.util.Log.e("Reminders", "One task was left out", e); // must not hold up the others
            }
        }
        prefs(context).edit().putLong("last", now).apply();

        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent alarm = alarm(context);
        alarms.cancel(alarm);
        if (next == Long.MAX_VALUE) return;
        // As an alarm clock: the only kind that is not held back while the phone sleeps, not even twice within minutes
        if (exact(context)) alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(next, open(context, null, null)), alarm);
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
    }

    private static void answer(Context context, Intent intent) {
        String id = intent.getStringExtra("task"), day = intent.getStringExtra("day"), from = intent.getStringExtra("at");
        boolean done = DONE.equals(intent.getAction());
        try {
            JSONArray tasks = read(context, "tasks"), answers = read(context, "answers");
            JSONObject answer = new JSONObject().put("id", id).put("day", day);
            if (done) answer.put("done", true);
            else {
                long to = Math.max(System.currentTimeMillis(), millis(from)) + LATER_MINUTES * MINUTE;
                answer.put("from", from).put("to", LocalDateTime.ofInstant(Instant.ofEpochMilli(to), ZoneId.systemDefault()).truncatedTo(ChronoUnit.MINUTES).toString());
            }
            for (int i = 0; i < tasks.length(); i++) {
                if (!tasks.getJSONObject(i).getString("id").equals(id)) continue;
                JSONArray times = tasks.getJSONObject(i).getJSONArray("times"), left = new JSONArray();
                for (int t = 0; t < times.length(); t++) {
                    JSONArray time = times.getJSONArray(t);
                    if (!time.getString(0).equals(day)) left.put(time);
                    else if (!done) left.put(new JSONArray().put(day).put(answer.getString("to")));
                }
                tasks.getJSONObject(i).put("times", left);
                answers.put(answer);
            }
            prefs(context).edit().putString("tasks", tasks.toString()).putString("answers", answers.toString()).apply();
        } catch (JSONException e) {
            android.util.Log.e("Reminders", "The answer was not stored", e);
            return; // the notification stays, to try again
        }
        manager(context).cancel(id, 1);
    }

    // ── Notifications ──

    private static void show(Context context, JSONObject task, JSONArray time, long at, long now) throws JSONException {
        String id = task.getString("id"), name = task.getString("name"), day = time.getString(0), wall = time.getString(1);
        LocalDateTime when = LocalDateTime.parse(wall);
        long minutes = (at - now + MINUTE - 1) / MINUTE;
        boolean late = now - at > 2 * MINUTE;
        String title = at > now ? name + " starts in " + minutes + (minutes == 1 ? " minute" : " minutes") : late ? "Missed: " + name : "It's time: " + name;
        String text = when.format(DateTimeFormatter.ofPattern(late ? "h:mm a, EEE d MMM" : "h:mm a", Locale.ENGLISH));
        String details = task.optString("details");

        Bundle extras = new Bundle();
        extras.putString("time", day + " " + wall);
        NotificationCompat.Builder note = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_reminder)
            .setColor(0xFF7C6CFF)
            .setContentTitle(title)
            .setContentText(details.isEmpty() ? text : text + "  " + details)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(details.isEmpty() ? text : text + "\n" + details))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setWhen(at)
            .setAutoCancel(true)
            .addExtras(extras)
            .setContentIntent(open(context, id, null));
        if (!id.equals("renew")) {
            note.addAction(0, "Done", button(context, DONE, id, day, wall))
                .addAction(0, "+" + LATER_MINUTES + " min", button(context, LATER, id, day, wall))
                .addAction(0, "Change time", open(context, id, day));
        }
        manager(context).notify(id, 1, note.build());
    }

    // Done, moved or deleted in the app or on another phone
    private static void removeOutdated(Context context, JSONArray tasks) throws JSONException {
        Set<String> valid = new HashSet<>();
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.getJSONObject(i);
            JSONArray times = task.getJSONArray("times");
            for (int t = 0; t < times.length(); t++) valid.add(task.getString("id") + " " + times.getJSONArray(t).getString(0) + " " + times.getJSONArray(t).getString(1));
        }
        for (StatusBarNotification shown : manager(context).getActiveNotifications()) {
            Notification note = shown.getNotification();
            if (shown.getTag() != null && note.extras.containsKey("time") && !valid.contains(shown.getTag() + " " + note.extras.getString("time"))) {
                manager(context).cancel(shown.getTag(), shown.getId());
            }
        }
    }

    // ── Small things ──

    private static PendingIntent alarm(Context context) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, Alarm.class), PendingIntent.FLAG_IMMUTABLE);
    }

    // The address makes the intents of two tasks different ones for Android
    private static PendingIntent button(Context context, String action, String id, String day, String wall) {
        Intent intent = new Intent(context, Alarm.class).setAction(action).setData(Uri.fromParts("task", id, day)).putExtra("task", id).putExtra("day", day).putExtra("at", wall);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent open(Context context, String id, String day) {
        Intent intent = new Intent(context, MainActivity.class).setData(Uri.fromParts("task", String.valueOf(id), day)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (id != null) intent.putExtra("task", id);
        if (day != null) intent.putExtra("day", day);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static long millis(String wall) {
        return LocalDateTime.parse(wall).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private static NotificationManager manager(Context context) {
        return context.getSystemService(NotificationManager.class);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context context, String key) {
        try {
            return new JSONArray(prefs(context).getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
}

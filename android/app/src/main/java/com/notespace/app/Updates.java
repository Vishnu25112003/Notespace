package com.notespace.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Tells when GitHub has a newer Notespace.apk than this one: to the page while the app is open, and once per version in
 * a notification while it is closed. build-apk.sh writes version.json. Only for the app from GitHub, a store updates by itself.
 */
@CapacitorPlugin(name = "Updates", permissions = @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }))
public class Updates extends Plugin {

    private static final String VERSION = "https://raw.githubusercontent.com/Vishnu25112003/Notespace/main/version.json";
    private static final String APK = "https://github.com/Vishnu25112003/Notespace/raw/main/Notespace.apk";
    private static final String CHANNEL = "updates";
    private static final int ID = 1;

    @Override
    public void load() {
        Context context = getContext();
        context.getSystemService(NotificationManager.class)
            .createNotificationChannel(new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT));
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(ID) != null) return; // setting it again would start the day over
        jobs.schedule(
            new JobInfo.Builder(ID, new ComponentName(context, Daily.class))
                .setPeriodic(TimeUnit.DAYS.toMillis(1))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build()
        );
    }

    @PluginMethod
    public void check(PluginCall call) {
        Context context = getContext();
        new Thread(() -> {
            try {
                long newest = newest();
                call.resolve(new JSObject().put("newer", newest > installed(context) ? newest : 0));
            } catch (Exception e) {
                call.reject("Could not look for an update", e);
            }
        }).start();
    }

    /** Android's own question, only if it was never answered. */
    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") == PermissionState.PROMPT) {
            requestPermissionForAlias("notifications", call, "asked");
        } else call.resolve();
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        call.resolve();
    }

    /** The phone's browser downloads the app, and Android asks to install it. */
    @PluginMethod
    public void open(PluginCall call) {
        try {
            getActivity().startActivity(download());
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("No browser on this phone", e);
        }
    }

    public static class Daily extends JobService {

        @Override
        public boolean onStartJob(JobParameters job) {
            new Thread(() -> {
                boolean failed = false;
                try {
                    tell(this, newest());
                } catch (Exception e) {
                    failed = true;
                }
                jobFinished(job, failed);
            }).start();
            return true;
        }

        @Override
        public boolean onStopJob(JobParameters job) {
            return true; // try again later
        }
    }

    private static void tell(Context context, long newest) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences("updates", Context.MODE_PRIVATE);
        if (newest <= installed(context) || newest <= prefs.getLong("told", 0)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return; // tell when they are allowed again
        PendingIntent open = PendingIntent.getActivity(context, 0, download(), PendingIntent.FLAG_IMMUTABLE);
        manager.notify(
            CHANNEL,
            ID,
            new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_reminder)
                .setColor(0xFF7C6CFF)
                .setContentTitle("New update available")
                .setContentText("Tap to download the new Notespace")
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
        );
        prefs.edit().putLong("told", newest).apply();
    }

    private static Intent download() {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(APK)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    private static long installed(Context context) throws Exception {
        return PackageInfoCompat.getLongVersionCode(context.getPackageManager().getPackageInfo(context.getPackageName(), 0));
    }

    private static long newest() throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(VERSION).openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(15_000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("GitHub answered " + connection.getResponseCode());
            ByteArrayOutputStream text = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] part = new byte[1024];
                for (int n; (n = in.read(part)) > 0 && text.size() < 10_000; ) text.write(part, 0, n);
            }
            return new JSONObject(text.toString("UTF-8")).getLong("versionCode");
        } finally {
            connection.disconnect();
        }
    }
}

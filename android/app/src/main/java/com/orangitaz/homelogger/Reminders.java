package com.orangitaz.homelogger;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * Daily reminder notifications on the phone. The web page hands over a small list of dates (tasks, documents,
 * warranties) whenever the data changes; everything after that runs here without the page being open:
 * once a day at the chosen hour, anything coming up, due or overdue is shown as one notification.
 * Nothing leaves the phone.
 */
public final class Reminders {
    private static final String PREFS = "reminders";
    private static final String CHANNEL = "reminders";
    static final String ACTION = "com.orangitaz.homelogger.REMIND";

    private Reminders() {}

    static void save(Context c, String json) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("config", json).apply();
        schedule(c);
    }

    private static JSONObject config(Context c) {
        try { return new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("config", "{}")); }
        catch (Exception e) { return new JSONObject(); }
    }

    /** Sets (or cancels) the next daily alarm. Inexact on purpose: no special alarm permission is needed. */
    static void schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, ReminderReceiver.class).setAction(ACTION), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        JSONObject cfg = config(c);
        if (am == null) return;
        if (!cfg.optBoolean("on", false)) { am.cancel(pi); return; }
        int hour = Math.max(0, Math.min(23, cfg.optInt("hour", 8)));
        LocalDateTime next = LocalDate.now().atTime(hour, 0);
        if (!next.isAfter(LocalDateTime.now().plusMinutes(1))) next = next.plusDays(1);
        long at = next.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        return nm != null && nm.areNotificationsEnabled();
    }

    static void post(Context c, String title, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !allowed(c)) return;
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new android.app.Notification.Builder(c, CHANNEL) : new android.app.Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle(title).setContentText(text.split("\n")[0])
                .setStyle(new android.app.Notification.BigTextStyle().bigText(text)).setContentIntent(tap).setAutoCancel(true);
        nm.notify(1, b.build());
    }

    /** Builds today's digest from the stored list and shows it. Each item is announced once per stage; overdue repeats weekly. */
    static void run(Context c) {
        try {
            JSONObject cfg = config(c);
            if (!cfg.optBoolean("on", false)) return;
            SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONObject sent = new JSONObject(sp.getString("sent", "{}"));
            LocalDate today = LocalDate.now();
            int lead = Math.max(0, cfg.optInt("lead", 7));
            JSONArray items = cfg.optJSONArray("items");
            List<String> lines = new ArrayList<>();
            JSONObject keep = new JSONObject();
            if (items != null) for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                LocalDate due = LocalDate.parse(it.getString("d"));
                String q = it.optString("q", "");
                if (q.length() == 10 && LocalDate.parse(q).isAfter(today)) continue;
                long n = ChronoUnit.DAYS.between(today, due);
                String kind = it.optString("k", "t");
                int l = it.has("l") && it.optInt("l", -1) >= 0 ? it.optInt("l") : ("t".equals(kind) ? lead : 30);
                String stage = n < 0 ? "overdue" : n == 0 ? "due" : n <= l ? "soon" : null;
                if (stage == null || ("w".equals(kind) && n < 0)) continue;
                String key = it.optString("id") + ":" + it.getString("d") + ":" + stage;
                String last = sent.optString(key, "");
                if (last.length() == 10) {
                    keep.put(key, last);
                    if (!"overdue".equals(stage) || ChronoUnit.DAYS.between(LocalDate.parse(last), today) < 7) continue;
                }
                String t = it.optString("t", "");
                String what = "d".equals(kind) ? (n < 0 ? "Expired: " : "Expiring: ") : "w".equals(kind) ? "Warranty ends: " : "overdue".equals(stage) ? "Overdue: " : "due".equals(stage) ? "Due today: " : "Coming up: ";
                lines.add(what + t + " (" + it.getString("d") + ")");
                keep.put(key, today.toString());
            }
            sp.edit().putString("sent", keep.toString()).apply();
            if (lines.isEmpty()) return;
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < lines.size() && i < 8; i++) { if (i > 0) sb.append('\n'); sb.append(lines.get(i)); }
            if (lines.size() > 8) sb.append("\n…and ").append(lines.size() - 8).append(" more");
            post(c, "HomeLogger: " + lines.size() + (lines.size() == 1 ? " reminder" : " reminders"), sb.toString());
        } catch (Exception ignored) {
            // A malformed list must never crash the app; the page sends a fresh one next time it opens.
        }
    }
}

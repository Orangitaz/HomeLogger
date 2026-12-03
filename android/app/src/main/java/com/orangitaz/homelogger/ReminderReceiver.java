package com.orangitaz.homelogger;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires the daily alarm (and re-arms it after a phone restart or an app update). */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (Reminders.ACTION.equals(a)) Reminders.run(context);
        Reminders.schedule(context);
    }
}

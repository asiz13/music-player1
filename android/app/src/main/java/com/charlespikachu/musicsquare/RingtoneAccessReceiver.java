package com.charlespikachu.musicsquare;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.telecom.TelecomManager;
import android.util.Log;

public class RingtoneAccessReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            && !TelecomManager.ACTION_DEFAULT_DIALER_CHANGED.equals(action)) return;
        PendingResult result = goAsync();
        new Thread(() -> {
            try {
                RingtoneUriAccess.restore(context);
            } catch (RuntimeException error) {
                Log.w("RingtoneUriAccess", "Cannot restore ringtone grants yet", error);
            } finally {
                result.finish();
            }
        }, "MusicSquareRestoreRingtoneAccess").start();
    }
}

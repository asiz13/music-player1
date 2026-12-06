package com.charlespikachu.musicsquare;

import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String WEB_CACHE_PREFS = "musicsquare-web-cache";
    private static final String WEB_CACHE_VERSION = "versionCode";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(MusicSquarePlugin.class);
        super.onCreate(savedInstanceState);
        invalidateWebCacheAfterUpdate();
    }

    @Override
    public void onStart() {
        super.onStart();
        setPlaybackAppVisible(true);
    }

    @Override
    public void onStop() {
        setPlaybackAppVisible(false);
        super.onStop();
    }

    private void setPlaybackAppVisible(boolean visible) {
        getSharedPreferences("musicsquare-playback", MODE_PRIVATE)
            .edit()
            .putBoolean("appVisible", visible)
            .apply();
        MusicPlaybackService.setActivityVisible(visible);
    }

    private void invalidateWebCacheAfterUpdate() {
        SharedPreferences preferences = getSharedPreferences(WEB_CACHE_PREFS, MODE_PRIVATE);
        int versionCode = installedVersionCode();
        if (versionCode <= 0 || preferences.getInt(WEB_CACHE_VERSION, -1) == versionCode) return;
        Bridge currentBridge = getBridge();
        WebView webView = currentBridge == null ? null : currentBridge.getWebView();
        if (webView == null) return;
        webView.post(() -> {
            webView.clearCache(true);
            preferences.edit().putInt(WEB_CACHE_VERSION, versionCode).apply();
            currentBridge.reload();
        });
    }

    private int installedVersionCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException ignored) {
            return 0;
        }
    }
}

package com.charlespikachu.musicsquare;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.webkit.MimeTypeMap;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.activity.result.ActivityResult;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.media.MediaMetadataRetriever;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.Transformer;

@CapacitorPlugin(
    name = "MusicSquare",
    permissions = {
        @Permission(alias = "ringtoneStorage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE })
    }
)
public class MusicSquarePlugin extends Plugin {
    private static final String PREFS = "musicsquare-downloads";
    private static final String PLAYBACK_PREFS = "musicsquare-playback";
    private static final String TREE_URI = "treeUri";
    private static final String TREE_NAME = "treeName";
    private static final int NOTIFICATION_PERMISSION_REQUEST = 7012;

    private final BroadcastReceiver playbackReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (MusicPlaybackService.ACTION_STATE.equals(intent.getAction())) {
                JSObject state = playbackStateFromIntent(intent);
                notifyListeners("playbackState", state);
                return;
            }
            if (MusicPlaybackService.ACTION_FLOATING_COMMAND.equals(intent.getAction())) {
                JSObject command = new JSObject();
                command.put("command", intent.getStringExtra("command"));
                if (intent.hasExtra("mode")) command.put("mode", intent.getStringExtra("mode"));
                notifyListeners("floatingCommand", command);
            }
        }
    };

    @Override
    public void load() {
        new Thread(() -> {
            try {
                RingtoneUriAccess.restore(getContext());
            } catch (RuntimeException error) {
                android.util.Log.w("RingtoneUriAccess", "Cannot restore ringtone grants yet", error);
            }
        }, "MusicSquareRingtoneAccess").start();
        IntentFilter filter = new IntentFilter(MusicPlaybackService.ACTION_STATE);
        filter.addAction(MusicPlaybackService.ACTION_FLOATING_COMMAND);
        if (Build.VERSION.SDK_INT >= 33) {
            getContext().registerReceiver(playbackReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            getContext().registerReceiver(playbackReceiver, filter);
        }
    }

    @Override
    protected void handleOnDestroy() {
        try {
            getContext().unregisterReceiver(playbackReceiver);
        } catch (IllegalArgumentException ignored) {
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void chooseLocalFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
            "audio/*", "text/plain", "application/x-subrip", "application/octet-stream"
        });
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, intent, "localFilesResult");
    }

    @PluginMethod
    public void chooseLocalMusicFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "localMusicFolderResult");
    }

    @PluginMethod
    public void prepareLocalAudio(PluginCall call) {
        String source = call.getString("uri");
        String requestedName = call.getString("name", "local-audio");
        if (source == null) {
            call.reject("缺少本地音频 URI");
            return;
        }
        Uri uri = Uri.parse(source);
        if (!"content".equals(uri.getScheme())) {
            call.reject("无效的本地音频 URI");
            return;
        }
        new Thread(() -> {
            File outputFile = null;
            try {
                String mime = getContext().getContentResolver().getType(uri);
                if ((mime == null || !mime.startsWith("audio/")) && !isEncryptedMusicFile(requestedName)) {
                    throw new java.io.IOException("所选文件不是音频");
                }
                File directory = new File(getContext().getFilesDir(), "local-audio");
                if (!directory.exists() && !directory.mkdirs()) {
                    throw new java.io.IOException("无法创建本地音频缓存目录");
                }
                String safeName = requestedName.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
                if (safeName.length() > 80) safeName = safeName.substring(safeName.length() - 80);
                String key = sha256(source).substring(0, 20);
                outputFile = new File(directory, key + "-" + safeName);
                if (!outputFile.exists()) {
                    try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                         OutputStream output = new FileOutputStream(outputFile)) {
                        if (input == null) throw new java.io.IOException("无法读取本地音频");
                        byte[] buffer = new byte[32768];
                        int count;
                        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                        output.flush();
                    }
                }
                JSObject response = new JSObject();
                response.put("path", outputFile.getAbsolutePath());
                response.put("name", safeName);
                call.resolve(response);
            } catch (Exception error) {
                if (outputFile != null && outputFile.exists()) outputFile.delete();
                call.reject("本地音频准备失败：" + (error.getMessage() == null ? "请重试" : error.getMessage()), error);
            }
        }, "MusicSquareLocalAudio").start();
    }

    @PluginMethod
    public void getAudioInfo(PluginCall call) {
        String source = call.getString("uri");
        if (source == null || source.isEmpty()) {
            call.reject("缺少本地音频 URI");
            return;
        }
        Uri uri = Uri.parse(source);
        String scheme = uri.getScheme();
        if (!"content".equalsIgnoreCase(scheme) && !"file".equalsIgnoreCase(scheme)) {
            call.reject("无效的本地音频 URI");
            return;
        }
        new Thread(() -> {
            MediaMetadataRetriever retriever = new MediaMetadataRetriever();
            try {
                retriever.setDataSource(getContext(), uri);
                String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                long durationMs = duration == null ? 0L : Long.parseLong(duration);
                if (durationMs <= 0L) throw new java.io.IOException("无法读取歌曲时长");
                String mimeType = getContext().getContentResolver().getType(uri);
                if (mimeType == null) mimeType = URLConnection.guessContentTypeFromName(queryDisplayName(uri));
                JSObject response = new JSObject();
                response.put("durationMs", durationMs);
                response.put("mimeType", mimeType == null ? "" : mimeType);
                response.put("name", queryDisplayName(uri));
                call.resolve(response);
            } catch (Exception error) {
                call.reject(
                    "读取歌曲时长失败：" + (error.getMessage() == null ? "请重试" : error.getMessage()),
                    error
                );
            } finally {
                try {
                    retriever.release();
                } catch (Exception ignored) {
                }
            }
        }, "MusicSquareAudioInfo").start();
    }

    @PluginMethod
    public void deleteLocalAudio(PluginCall call) {
        String source = call.getString("uri");
        String ringtoneSource = call.getString("ringtoneUri", "");
        if (source == null || source.isEmpty()) {
            call.reject("缺少本地歌曲地址");
            return;
        }
        Uri uri = Uri.parse(source);
        String scheme = uri.getScheme();
        if (!"content".equalsIgnoreCase(scheme) && !"file".equalsIgnoreCase(scheme)) {
            call.reject("该歌曲不是手机本地文件");
            return;
        }
        new Thread(() -> {
            boolean deleted = false;
            try {
                if ("file".equalsIgnoreCase(scheme)) {
                    File file = new File(uri.getPath() == null ? "" : uri.getPath());
                    deleted = file.exists() && file.delete();
                } else {
                    try {
                        deleted = DocumentsContract.deleteDocument(getContext().getContentResolver(), uri);
                    } catch (Exception ignored) {
                    }
                    if (!deleted) {
                        deleted = getContext().getContentResolver().delete(uri, null, null) > 0;
                    }
                }
                if (!deleted) throw new java.io.IOException("系统未允许删除该文件");
                try {
                    getContext().getContentResolver().releasePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    );
                } catch (Exception ignored) {
                }
                boolean ringtoneDeleted = true;
                java.util.LinkedHashSet<String> ringtoneSources = new java.util.LinkedHashSet<>();
                if (ringtoneSource != null && !ringtoneSource.isEmpty()) ringtoneSources.add(ringtoneSource);
                JSArray copies = call.getArray("ringtoneCopyUris", new JSArray());
                for (int index = 0; index < copies.length(); index++) {
                    String copy = copies.optString(index, "");
                    if (!copy.isEmpty()) ringtoneSources.add(copy);
                }
                for (String ringtoneUri : ringtoneSources) {
                    try {
                        if (!deleteRingtoneUri(Uri.parse(ringtoneUri))) ringtoneDeleted = false;
                    } catch (Exception error) {
                        ringtoneDeleted = false;
                    }
                }
                call.resolve(
                    new JSObject()
                        .put("deleted", true)
                        .put("ringtoneDeleted", ringtoneDeleted)
                );
            } catch (SecurityException error) {
                call.reject("系统未授予删除权限，文件仍然保留", error);
            } catch (Exception error) {
                call.reject(
                    "删除手机文件失败：" + (error.getMessage() == null ? "文件仍然保留" : error.getMessage()),
                    error
                );
            }
        }, "MusicSquareDeleteLocalAudio").start();
    }

    @PluginMethod
    public void deleteRingtoneCopy(PluginCall call) {
        String source = call.getString("uri");
        if (source == null || source.isEmpty()) {
            call.reject("缺少铃声副本地址");
            return;
        }
        Uri uri = Uri.parse(source);
        String scheme = uri.getScheme();
        if (!"content".equalsIgnoreCase(scheme) && !"file".equalsIgnoreCase(scheme)) {
            call.reject("该铃声副本不是可删除的本地文件");
            return;
        }
        new Thread(() -> {
            try {
                boolean deleted = deleteRingtoneUri(uri);
                if (!deleted) throw new java.io.IOException("系统未允许删除该铃声副本");
                call.resolve(new JSObject().put("deleted", true));
            } catch (Exception error) {
                call.reject(
                    "删除铃声副本失败：" + (error.getMessage() == null ? "文件仍然保留" : error.getMessage()),
                    error
                );
            }
        }, "MusicSquareDeleteRingtoneCopy").start();
    }

    private boolean deleteRingtoneUri(Uri uri) throws java.io.IOException {
        if (uri == null) return true;
        String scheme = uri.getScheme();
        if ("file".equalsIgnoreCase(scheme)) {
            File file = new File(uri.getPath() == null ? "" : uri.getPath());
            return !file.exists() || file.delete();
        }
        if (!"content".equalsIgnoreCase(scheme)) {
            throw new java.io.IOException("无效的铃声文件地址");
        }
        try {
            Uri activeUri = RingtoneManager.getActualDefaultRingtoneUri(getContext(), RingtoneManager.TYPE_RINGTONE);
            if (sameRingtoneUri(uri, resolveRingtoneUri(activeUri))) {
                if (!Settings.System.canWrite(getContext())) {
                    throw new java.io.IOException("此副本仍是当前铃声，请先更换系统铃声再删除");
                }
                Uri replacement = null;
                try (Cursor cursor = getContext().getContentResolver().query(
                    MediaStore.Audio.Media.INTERNAL_CONTENT_URI,
                    new String[] { MediaStore.Audio.Media._ID },
                    MediaStore.Audio.Media.IS_RINGTONE + " != 0",
                    null,
                    null
                )) {
                    if (cursor != null && cursor.moveToFirst()) {
                        replacement = ContentUris.withAppendedId(
                            MediaStore.Audio.Media.INTERNAL_CONTENT_URI, cursor.getLong(0)
                        );
                    }
                }
                RingtoneManager.setActualDefaultRingtoneUri(
                    getContext(),
                    RingtoneManager.TYPE_RINGTONE,
                    replacement
                );
                if (isDefaultRingtone(uri)) {
                    throw new java.io.IOException("系统未允许更换当前铃声，副本仍保留");
                }
            }
            int deleted = getContext().getContentResolver().delete(uri, null, null);
            // A zero-row delete means the generated ringtone was already removed.
            if (deleted >= 0) RingtoneUriAccess.forget(getContext(), uri);
            return deleted >= 0;
        } catch (SecurityException error) {
            throw new java.io.IOException("系统未授予删除铃声副本的权限", error);
        }
    }

    private String sha256(String value) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder(digest.length * 2);
        for (byte part : digest) result.append(String.format("%02x", part));
        return result.toString();
    }

    @PluginMethod
    public void musicFreeRequest(PluginCall call) {
        String source = call.getString("url");
        if (source == null || !(source.startsWith("https://") || source.startsWith("http://"))) {
            call.reject("无效的音源请求地址");
            return;
        }
        String method = call.getString("method", "GET").toUpperCase(java.util.Locale.ROOT);
        if (!method.matches("GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS")) {
            call.reject("不支持的音源请求方法");
            return;
        }
        String body = call.getString("body");
        if (body != null && body.length() > 2_000_000) {
            call.reject("音源请求内容过大");
            return;
        }
        JSObject headers = call.getObject("headers");
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(source).openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(20000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestMethod(method);
                connection.setRequestProperty("User-Agent", "MusicSquare/1.0 Android");
                if (headers != null) {
                    java.util.Iterator<String> names = headers.keys();
                    while (names.hasNext()) {
                        String name = names.next();
                        if (name == null || name.isEmpty()) continue;
                        String lower = name.toLowerCase(java.util.Locale.ROOT);
                        if (lower.equals("host") || lower.equals("content-length")
                            || lower.equals("connection") || lower.equals("transfer-encoding")) continue;
                        String value = headers.optString(name, "");
                        if (!value.isEmpty()) connection.setRequestProperty(name, value);
                    }
                }
                if (body != null && !body.isEmpty()
                    && !(method.equals("GET") || method.equals("HEAD"))) {
                    connection.setDoOutput(true);
                    byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                    connection.setFixedLengthStreamingMode(payload.length);
                    try (OutputStream output = connection.getOutputStream()) {
                        output.write(payload);
                    }
                }

                int status = connection.getResponseCode();
                InputStream responseStream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                ByteArrayOutputStream responseBytes = new ByteArrayOutputStream();
                if (responseStream != null) {
                    try (InputStream input = responseStream) {
                        byte[] buffer = new byte[16384];
                        int count;
                        int total = 0;
                        while ((count = input.read(buffer)) != -1) {
                            total += count;
                            if (total > 5_000_000) throw new java.io.IOException("音源响应内容过大");
                            responseBytes.write(buffer, 0, count);
                        }
                    }
                }

                JSObject responseHeaders = new JSObject();
                for (java.util.Map.Entry<String, java.util.List<String>> entry : connection.getHeaderFields().entrySet()) {
                    String name = entry.getKey();
                    if (name == null || entry.getValue() == null || entry.getValue().isEmpty()) continue;
                    responseHeaders.put(name.toLowerCase(java.util.Locale.ROOT), String.join(", ", entry.getValue()));
                }
                JSObject response = new JSObject();
                response.put("status", status);
                response.put("statusText", connection.getResponseMessage());
                response.put("headers", responseHeaders);
                response.put("body", responseBytes.toString(StandardCharsets.UTF_8.name()));
                call.resolve(response);
            } catch (Exception error) {
                call.reject("音源请求失败：" + (error.getMessage() == null ? "请稍后重试" : error.getMessage()), error);
            } finally {
                if (connection != null) connection.disconnect();
            }
        }, "MusicSquareMusicFreeRequest").start();
    }

    @ActivityCallback
    private void localFilesResult(PluginCall call, ActivityResult result) {
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Intent data = result.getData();
        JSArray files = new JSArray();
        if (data.getData() != null) appendLocalFile(files, data.getData(), data.getFlags());
        if (data.getClipData() != null) {
            for (int index = 0; index < data.getClipData().getItemCount(); index++) {
                Uri uri = data.getClipData().getItemAt(index).getUri();
                if (uri != null) appendLocalFile(files, uri, data.getFlags());
            }
        }
        JSObject response = new JSObject();
        response.put("files", files);
        call.resolve(response);
    }

    @ActivityCallback
    private void localMusicFolderResult(PluginCall call, ActivityResult result) {
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            call.reject("未能读取所选音乐文件夹");
            return;
        }
        int grants = result.getData().getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, grants);
        } catch (SecurityException error) {
            call.reject("无法保存音乐文件夹访问权限", error);
            return;
        }
        new Thread(() -> {
            try {
                JSArray files = new JSArray();
                int[] scanned = { 0 };
                scanLocalMusicFolder(
                    treeUri,
                    DocumentsContract.getTreeDocumentId(treeUri),
                    "",
                    0,
                    files,
                    scanned
                );
                call.resolve(new JSObject().put("files", files));
            } catch (Exception error) {
                call.reject("扫描本地音乐失败：" + (error.getMessage() == null ? "请重试" : error.getMessage()), error);
            }
        }, "MusicSquareLocalMusicScan").start();
    }

    private void scanLocalMusicFolder(
        Uri treeUri,
        String documentId,
        String parentPath,
        int depth,
        JSArray files,
        int[] scanned
    ) throws Exception {
        if (depth > 12 || scanned[0] >= 2000) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, documentId);
        String[] projection = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE
        };
        try (Cursor cursor = getContext().getContentResolver().query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext() && scanned[0] < 2000) {
                String childId = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                if (childId == null || name == null) continue;
                String relativePath = parentPath.isEmpty() ? name : parentPath + "/" + name;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    scanLocalMusicFolder(treeUri, childId, relativePath, depth + 1, files, scanned);
                } else if (isLocalAudioFile(name, mime) || isLocalLyricFile(name)) {
                    Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId);
                    appendLocalFile(
                        files,
                        fileUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                        relativePath
                    );
                    scanned[0]++;
                }
            }
        }
    }

    private boolean isLocalAudioFile(String name, String mime) {
        return (mime != null && mime.startsWith("audio/"))
            || name.matches("(?i).+\\.(mp3|m4a|flac|wav|ogg|aac|opus|wma|aiff)$")
            || isEncryptedMusicFile(name);
    }

    private boolean isEncryptedMusicFile(String name) {
        return name != null && (name.matches(
            "(?i).+\\.(ncm|mflac|mflac0|mgg|mgg0|mgg1|mggl|mmp4|qmcflac|qmcogg|qmc0|qmc2|qmc3|qmc4|qmc6|qmc8|tkm|bkcmp3|bkcm4a|bkcflac|bkcwav|bkcape|bkcogg|bkcwma|kgm|kgma|vpr|kgg|kwm|666c6163|6d7033|6f6767|6d3461|776176)$"
        ) || name.matches("(?i).+\\.(?:kgm|kgma|vpr)\\.(?:flac|mp3|m4a|wav|ogg|ape|aiff|aac)$"));
    }

    private boolean isLocalLyricFile(String name) {
        return name.matches("(?i).+\\.(lrc|txt)$");
    }

    private void appendLocalFile(JSArray files, Uri uri, int resultFlags) {
        appendLocalFile(files, uri, resultFlags, null);
    }

    private void appendLocalFile(JSArray files, Uri uri, int resultFlags, String relativePath) {
        int grants = resultFlags & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, grants);
        } catch (SecurityException ignored) {
        }
        String name = queryDisplayName(uri);
        String mime = getContext().getContentResolver().getType(uri);
        if (mime == null) mime = URLConnection.guessContentTypeFromName(name);
        String extension = MimeTypeMap.getFileExtensionFromUrl(name);
        boolean lyric = "lrc".equalsIgnoreCase(extension) || "txt".equalsIgnoreCase(extension);
        boolean encrypted = isEncryptedMusicFile(name);
        boolean audio = (mime != null && mime.startsWith("audio/"))
            || name.matches("(?i).+\\.(mp3|m4a|flac|wav|ogg|aac|opus|wma|aiff)$")
            || encrypted;
        if (!audio && !lyric) return;

        JSObject item = new JSObject();
        item.put("name", name);
        item.put("uri", uri.toString());
        item.put("mime", mime == null ? "" : mime);
        item.put("kind", lyric ? "lyrics" : "audio");
        if (encrypted) item.put("encrypted", true);
        if (relativePath != null) item.put("relativePath", relativePath);
        if (audio && !encrypted) {
            MediaMetadataRetriever retriever = new MediaMetadataRetriever();
            try {
                retriever.setDataSource(getContext(), uri);
                item.put("title", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE));
                item.put("artist", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST));
                item.put("album", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM));
                String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (duration != null && !duration.isEmpty()) {
                    item.put("durationMs", Long.parseLong(duration));
                }
                String lyrics = readEmbeddedLyrics(uri);
                if (lyrics != null && !lyrics.trim().isEmpty()) item.put("lyrics", lyrics);
            } catch (Exception ignored) {
            } finally {
                try {
                    retriever.release();
                } catch (Exception ignored) {
                }
            }
        } else if (!audio) {
            try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
                if (input != null) {
                    ByteArrayOutputStream bytesOutput = new ByteArrayOutputStream();
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) bytesOutput.write(buffer, 0, count);
                    byte[] bytes = bytesOutput.toByteArray();
                    String text = new String(bytes, StandardCharsets.UTF_8);
                    if (text.indexOf('\uFFFD') >= 0) {
                        try {
                            text = new String(bytes, Charset.forName("GB18030"));
                        } catch (Exception ignored) {
                        }
                    }
                    item.put("text", text);
                }
            } catch (Exception ignored) {
            }
        }
        files.put(item);
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor cursor = getContext().getContentResolver().query(
            uri,
            new String[] { OpenableColumns.DISPLAY_NAME },
            null,
            null,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
        } catch (Exception ignored) {
        }
        String name = uri.getLastPathSegment();
        return name == null ? "local-audio" : name;
    }

    private String readEmbeddedLyrics(Uri uri) {
        if (!queryDisplayName(uri).matches("(?i).+\\.mp3$")) return "";
        try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
            if (input == null) return "";
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while (output.size() < 65536 && (count = input.read(buffer, 0, Math.min(buffer.length, 65536 - output.size()))) != -1) {
                output.write(buffer, 0, count);
            }
            byte[] data = output.toByteArray();
            if (data.length < 10 || data[0] != 'I' || data[1] != 'D' || data[2] != '3') return "";
            int version = data[3] & 0xff;
            int tagSize = ((data[6] & 0x7f) << 21) | ((data[7] & 0x7f) << 14)
                | ((data[8] & 0x7f) << 7) | (data[9] & 0x7f);
            int offset = 10;
            int limit = Math.min(data.length, tagSize + 10);
            while (offset + 10 <= limit) {
                boolean oldFrames = version == 2;
                int headerSize = oldFrames ? 6 : 10;
                int idLength = oldFrames ? 3 : 4;
                if (offset + headerSize > limit) break;
                String id = new String(data, offset, idLength, StandardCharsets.ISO_8859_1);
                int size;
                if (oldFrames) {
                    size = ((data[offset + 3] & 0xff) << 16)
                        | ((data[offset + 4] & 0xff) << 8) | (data[offset + 5] & 0xff);
                } else if (version == 4) {
                    size = ((data[offset + 4] & 0x7f) << 21) | ((data[offset + 5] & 0x7f) << 14)
                        | ((data[offset + 6] & 0x7f) << 7) | (data[offset + 7] & 0x7f);
                } else {
                    size = ((data[offset + 4] & 0xff) << 24) | ((data[offset + 5] & 0xff) << 16)
                        | ((data[offset + 6] & 0xff) << 8) | (data[offset + 7] & 0xff);
                }
                int start = offset + headerSize;
                int end = start + size;
                if (size <= 0 || end > limit) break;
                if ((oldFrames && "ULT".equals(id)) || "USLT".equals(id)) {
                    int encoding = data[start] & 0xff;
                    int cursor = start + 4;
                    if (encoding == 1 || encoding == 2) {
                        while (cursor + 1 < end && (data[cursor] != 0 || data[cursor + 1] != 0)) cursor += 2;
                        cursor += 2;
                    } else {
                        while (cursor < end && data[cursor] != 0) cursor++;
                        cursor++;
                    }
                    cursor = Math.min(cursor, end);
                    String charset = encoding == 0 ? "ISO-8859-1"
                        : encoding == 2 ? "UTF-16BE" : encoding == 3 ? "UTF-8" : "UTF-16";
                    return new String(data, cursor, end - cursor, Charset.forName(charset)).replace("\u0000", "").trim();
                }
                offset = end;
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("缺少可播放地址");
            return;
        }
        Long positionMs = readPositionMs(call, "positionMs");
        if (positionMs == null) {
            call.reject("播放位置必须为有效的毫秒数");
            return;
        }
        Intent intent = MusicPlaybackService.serviceIntent(getContext(), MusicPlaybackService.ACTION_PLAY)
            .putExtra("url", url)
            .putExtra("trackUid", call.getString("trackUid", ""))
            .putExtra("title", call.getString("title", ""))
            .putExtra("artist", call.getString("artist", ""))
            .putExtra("headers", call.getString("headers", "{}"))
            .putExtra("position", positionMs.longValue());
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void setPlaybackQueue(PluginCall call) {
        String queue = call.getString("queue", "");
        if (queue == null || queue.isEmpty()) {
            call.reject("播放队列不能为空");
            return;
        }
        if (queue.length() > 2_000_000) {
            call.reject("播放队列过大");
            return;
        }
        if (!MusicPlaybackService.isRunning()) {
            call.reject("请先开始播放");
            return;
        }
        Intent intent = MusicPlaybackService.serviceIntent(getContext(), MusicPlaybackService.ACTION_QUEUE)
            .putExtra("queue", queue)
            .putExtra("index", call.getInt("index", 0))
            .putExtra("append", call.getBoolean("append", false))
            .putExtra("playMode", call.getString("playMode", "list"));
        sendPlaybackCommand(intent);
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        sendPlaybackCommand(MusicPlaybackService.ACTION_PAUSE);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        sendPlaybackCommand(MusicPlaybackService.ACTION_STOP);
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        sendPlaybackCommand(MusicPlaybackService.ACTION_RESUME);
        call.resolve();
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        if (!MusicPlaybackService.isRunning()) {
            call.reject("播放器服务未运行，未发送跳转请求");
            return;
        }
        Long positionMs = readPositionMs(call, "positionMs");
        if (positionMs == null) {
            call.reject("跳转位置必须为有效的毫秒数");
            return;
        }
        Intent intent = MusicPlaybackService.serviceIntent(getContext(), MusicPlaybackService.ACTION_SEEK)
            .putExtra("position", positionMs.longValue())
            .putExtra("seekId", call.getString("seekId", ""));
        sendPlaybackCommand(intent);
        call.resolve();
    }

    static Long readPositionMs(PluginCall call, String key) {
        Object value = call.getData().opt(key);
        if (value == null) return 0L;
        if (!(value instanceof Number)) return null;
        double milliseconds = ((Number) value).doubleValue();
        if (!Double.isFinite(milliseconds) || milliseconds < 0 || milliseconds > Long.MAX_VALUE) return null;
        // JSON numbers can arrive as Integer, Long, or Double.
        return Math.round(milliseconds);
    }

    @PluginMethod
    public void setAsRingtone(PluginCall call) {
        String rawUri = call.getString("uri");
        if (rawUri == null || rawUri.isEmpty()) {
            call.reject("缺少本地歌曲地址");
            return;
        }
        Uri sourceUri = Uri.parse(rawUri);
        String scheme = sourceUri.getScheme();
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
            call.reject("请先将歌曲下载到本地，再设置为来电铃声");
            return;
        }
        if (!"content".equalsIgnoreCase(scheme) && !"file".equalsIgnoreCase(scheme)) {
            call.reject("无效的本地歌曲地址，请重新导入歌曲");
            return;
        }
        if (!Settings.System.canWrite(getContext())) {
            Intent permissionIntent = new Intent(
                Settings.ACTION_MANAGE_WRITE_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            try {
                startActivityForResult(call, permissionIntent, "ringtoneWriteSettingsResult");
            } catch (Exception error) {
                call.reject("无法打开系统设置授权页面", error);
            }
            return;
        }
        requestStorageOrSetRingtone(call, sourceUri);
    }

    @ActivityCallback
    private void ringtoneWriteSettingsResult(PluginCall call, ActivityResult result) {
        if (!Settings.System.canWrite(getContext())) {
            call.reject("未授予修改系统设置权限");
            return;
        }
        String rawUri = call.getString("uri");
        if (rawUri == null || rawUri.isEmpty()) {
            call.reject("缺少本地歌曲地址");
            return;
        }
        requestStorageOrSetRingtone(call, Uri.parse(rawUri));
    }

    private void requestStorageOrSetRingtone(PluginCall call, Uri sourceUri) {
        if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissionForAlias("ringtoneStorage", call, "ringtoneStoragePermissionResult");
            return;
        }
        copyAndSetRingtone(call, sourceUri);
    }

    @PermissionCallback
    private void ringtoneStoragePermissionResult(PluginCall call) {
        if (
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED
        ) {
            call.reject("未授予保存系统铃声所需的存储权限");
            return;
        }
        String rawUri = call.getString("uri");
        if (rawUri == null || rawUri.isEmpty()) {
            call.reject("缺少本地歌曲地址");
            return;
        }
        copyAndSetRingtone(call, Uri.parse(rawUri));
    }

    private void copyAndSetRingtone(PluginCall call, Uri sourceUri) {
        Long parsedStartMs = readPositionMs(call, "startMs");
        Long parsedEndMs = readPositionMs(call, "endMs");
        if (parsedStartMs == null || parsedEndMs == null) {
            call.reject("铃声片段起止时间无效");
            return;
        }
        long startMs = Math.max(0L, parsedStartMs);
        long requestedEndMs = Math.max(0L, parsedEndMs);
        if (requestedEndMs > 0L && requestedEndMs <= startMs + 999L) {
            call.reject("铃声结束时间必须晚于开始时间，至少保留 1 秒");
            return;
        }
        String title = call.getString("title", "六日来电铃声");
        String safeTitle = title == null ? "六日来电铃声" : title.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (safeTitle.isEmpty()) safeTitle = "六日来电铃声";
        final String finalTitle = safeTitle;
        if (requestedEndMs <= startMs) {
            new Thread(
                () -> copyRingtoneToSystem(call, sourceUri, finalTitle, null),
                "MusicSquareSetRingtone"
            ).start();
            return;
        }

        File clipFile = new File(
            getContext().getCacheDir(),
            "ringtone-clip-" + System.currentTimeMillis() + ".m4a"
        );
        if (clipFile.exists()) clipFile.delete();
        final long clipEndMs = requestedEndMs;
        new Handler(Looper.getMainLooper()).post(() -> {
            AtomicBoolean finished = new AtomicBoolean(false);
            Transformer.Listener listener = new Transformer.Listener() {
                @Override
                public void onCompleted(Composition composition, ExportResult exportResult) {
                    if (!finished.compareAndSet(false, true)) return;
                    new Thread(() -> {
                        try {
                            long actualDurationMs = readAudioDurationMs(clipFile);
                            long expectedDurationMs = clipEndMs - startMs;
                            if (
                                actualDurationMs > 0L
                                    && Math.abs(actualDurationMs - expectedDurationMs) > 2000L
                            ) {
                                throw new java.io.IOException(
                                    "生成片段时长 "
                                        + actualDurationMs
                                        + "ms，与选择的 "
                                        + expectedDurationMs
                                        + "ms 不一致"
                                );
                            }
                            copyRingtoneToSystem(
                                call,
                                Uri.fromFile(clipFile),
                                finalTitle + "-片段",
                                "m4a"
                            );
                        } catch (Exception error) {
                            call.reject(
                                "铃声片段校验失败："
                                    + (error.getMessage() == null ? "请重试" : error.getMessage()),
                                error
                            );
                        } finally {
                            if (clipFile.exists()) clipFile.delete();
                        }
                    }, "MusicSquareSaveRingtoneClip").start();
                }

                @Override
                public void onError(
                    Composition composition,
                    ExportResult exportResult,
                    ExportException exportException
                ) {
                    if (!finished.compareAndSet(false, true)) return;
                    if (clipFile.exists()) clipFile.delete();
                    call.reject(
                        "裁剪铃声片段失败："
                            + (exportException.getMessage() == null ? "请更换本地歌曲后重试" : exportException.getMessage()),
                        exportException
                    );
                }
            };
            try {
                MediaItem.ClippingConfiguration clipping =
                    new MediaItem.ClippingConfiguration.Builder()
                        .setStartPositionMs(startMs)
                        .setEndPositionMs(clipEndMs)
                        .build();
                MediaItem mediaItem = new MediaItem.Builder()
                    .setUri(sourceUri)
                    .setClippingConfiguration(clipping)
                    .build();
                EditedMediaItem editedItem = new EditedMediaItem.Builder(mediaItem)
                    .setRemoveVideo(true)
                    .build();
                Transformer transformer = new Transformer.Builder(getContext())
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .addListener(listener)
                    .build();
                transformer.start(editedItem, clipFile.getAbsolutePath());
            } catch (Exception error) {
                if (finished.compareAndSet(false, true)) {
                    if (clipFile.exists()) clipFile.delete();
                    call.reject(
                        "无法裁剪铃声片段：" + (error.getMessage() == null ? "请重试" : error.getMessage()),
                        error
                    );
                }
            }
        });
    }

    private long readAudioDurationMs(File file) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(file.getAbsolutePath());
            String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            return duration == null ? 0L : Long.parseLong(duration);
        } catch (Exception ignored) {
            return 0L;
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {
            }
        }
    }

    private void copyRingtoneToSystem(
        PluginCall call,
        Uri sourceUri,
        String safeTitle,
        String forcedExtension
    ) {
        Uri destinationUri = null;
        File legacyOutputFile = null;
        boolean published = false;
        try {
            String mimeType = getContext().getContentResolver().getType(sourceUri);
            if (mimeType == null || !mimeType.startsWith("audio/")) {
                if ("m4a".equals(forcedExtension)) mimeType = "audio/mp4";
                else {
                    String guessed = URLConnection.guessContentTypeFromName(queryDisplayName(sourceUri));
                    mimeType = guessed != null && guessed.startsWith("audio/") ? guessed : "audio/mpeg";
                }
            }
            String extension = forcedExtension == null
                ? MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)
                : forcedExtension;
            if (extension == null || extension.isEmpty()) extension = "mp3";
            String fileName = safeTitle + "-" + java.util.UUID.randomUUID() + "." + extension;

            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            android.content.ContentResolver resolver = getContext().getContentResolver();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_RINGTONES);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                destinationUri = resolver.insert(collection, values);
                if (destinationUri == null) throw new java.io.IOException("无法创建系统铃声文件");
                try (InputStream input = resolver.openInputStream(sourceUri);
                    OutputStream output = resolver.openOutputStream(destinationUri, "w")) {
                    copyRingtoneBytes(input, output);
                }
                ContentValues ready = new ContentValues();
                ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(destinationUri, ready, null, null);
                if (!isMediaStoreItemPublished(resolver, destinationUri)) {
                    throw new java.io.IOException("系统未能发布铃声文件");
                }
            } else {
                File ringtoneDirectory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_RINGTONES);
                if (!ringtoneDirectory.exists() && !ringtoneDirectory.mkdirs()) {
                    throw new java.io.IOException("无法创建系统铃声目录");
                }
                legacyOutputFile = new File(ringtoneDirectory, fileName);
                try (InputStream input = resolver.openInputStream(sourceUri);
                    OutputStream output = new FileOutputStream(legacyOutputFile)) {
                    copyRingtoneBytes(input, output);
                }
                CountDownLatch scanned = new CountDownLatch(1);
                AtomicReference<Uri> scannedUri = new AtomicReference<>();
                MediaScannerConnection.scanFile(
                    getContext(),
                    new String[] { legacyOutputFile.getAbsolutePath() },
                    new String[] { mimeType },
                    (path, uri) -> {
                        scannedUri.set(uri);
                        scanned.countDown();
                    }
                );
                if (!scanned.await(15, TimeUnit.SECONDS) || scannedUri.get() == null) {
                    throw new java.io.IOException("系统未完成铃声文件扫描，请重试");
                }
                destinationUri = scannedUri.get();
            }

            // MediaStore derives ringtone flags from Ringtones/; scanned metadata is read-only.
            verifyReadableRingtone(resolver, destinationUri);
            published = true;
            RingtoneUriAccess.rememberAndGrant(getContext(), destinationUri);
            String applyMethod = applyDefaultRingtone(destinationUri);
            if (applyMethod != null) {
                completeRingtoneApply(call, destinationUri, applyMethod);
                return;
            }
            openRingtonePicker(call, destinationUri);
        } catch (Exception error) {
            if (published && destinationUri != null) {
                call.resolve(ringtoneResult(call, destinationUri, false, "manual"));
            } else {
                if (destinationUri != null) {
                    try {
                        getContext().getContentResolver().delete(destinationUri, null, null);
                    } catch (Exception ignored) {
                    }
                }
                if (legacyOutputFile != null && legacyOutputFile.exists()) legacyOutputFile.delete();
                call.reject("设置来电铃声失败：" + (error.getMessage() == null ? "请重试" : error.getMessage()), error);
            }
        }
    }

    private boolean isMediaStoreItemPublished(
        android.content.ContentResolver resolver,
        Uri uri
    ) {
        try (Cursor cursor = resolver.query(
            uri,
            new String[] { MediaStore.MediaColumns.IS_PENDING },
            null,
            null,
            null
        )) {
            return cursor != null && cursor.moveToFirst()
                && (cursor.isNull(0) || cursor.getInt(0) == 0);
        } catch (Exception ignored) {
            return false;
        }
    }

    private void verifyReadableRingtone(
        android.content.ContentResolver resolver,
        Uri uri
    ) throws java.io.IOException {
        String mimeType = resolver.getType(uri);
        if (mimeType != null && !mimeType.startsWith("audio/")) {
            throw new java.io.IOException("系统登记的文件类型不是音频");
        }
        try (InputStream input = resolver.openInputStream(uri)) {
            if (input == null || input.read() < 0) {
                throw new java.io.IOException("系统铃声文件为空或无法读取");
            }
        }
    }

    private String applyDefaultRingtone(Uri uri) {
        Uri previousUri = RingtoneManager.getActualDefaultRingtoneUri(
            getContext(),
            RingtoneManager.TYPE_RINGTONE
        );
        try {
            RingtoneManager.setActualDefaultRingtoneUri(
                getContext(),
                RingtoneManager.TYPE_RINGTONE,
                uri
            );
        } catch (Exception ignored) {
        }
        if (isAppliedRingtone(uri)) return "ringtone-manager";

        try {
            boolean written = Settings.System.putString(
                getContext().getContentResolver(),
                Settings.System.RINGTONE,
                uri.toString()
            );
            // Older Android versions fill the system ringtone cache in this API.
            if (written) {
                RingtoneManager.setActualDefaultRingtoneUri(getContext(), RingtoneManager.TYPE_RINGTONE, uri);
            }
        } catch (Exception ignored) {
        }
        if (isAppliedRingtone(uri)) return "settings";
        if (isDefaultRingtone(uri)) {
            try {
                RingtoneManager.setActualDefaultRingtoneUri(
                    getContext(), RingtoneManager.TYPE_RINGTONE, previousUri
                );
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private boolean isDefaultRingtone(Uri expectedUri) {
        try {
            Uri actualUri = RingtoneManager.getActualDefaultRingtoneUri(
                getContext(),
                RingtoneManager.TYPE_RINGTONE
            );
            return sameRingtoneUri(expectedUri, resolveRingtoneUri(actualUri));
        } catch (Exception ignored) {
        }
        try {
            String configuredUri = Settings.System.getString(
                getContext().getContentResolver(),
                Settings.System.RINGTONE
            );
            return sameRingtoneUri(
                expectedUri,
                resolveRingtoneUri(configuredUri == null ? null : Uri.parse(configuredUri))
            );
        } catch (Exception ignored) {
            return false;
        }
    }

    private Uri resolveRingtoneUri(Uri uri) {
        if (uri == null) return null;
        try {
            Uri resolved = getContext().getContentResolver().uncanonicalize(uri);
            return resolved == null ? uri : resolved;
        } catch (Exception ignored) {
            return uri;
        }
    }

    private boolean isAppliedRingtone(Uri uri) {
        if (!isDefaultRingtone(uri)) return false;
        MediaPlayer player = new MediaPlayer();
        MediaMetadataRetriever metadata = new MediaMetadataRetriever();
        try {
            metadata.setDataSource(getContext(), uri);
            String duration = metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            long expectedDuration = duration == null ? 0L : Long.parseLong(duration);
            // Prepare without playback through the same default/cache URI used for incoming calls.
            player.setDataSource(getContext(), Settings.System.DEFAULT_RINGTONE_URI);
            player.prepare();
            return expectedDuration > 0L && player.getDuration() > 0
                && Math.abs(player.getDuration() - expectedDuration) <= 1000L;
        } catch (Exception ignored) {
            return false;
        } finally {
            player.release();
            try {
                metadata.release();
            } catch (Exception ignored) {
            }
        }
    }

    static boolean sameRingtoneUri(Uri first, Uri second) {
        if (first == null || second == null) return false;
        if (first.equals(second)) return true;
        if (
            !"content".equalsIgnoreCase(first.getScheme())
                || !"content".equalsIgnoreCase(second.getScheme())
                || !"media".equals(first.getAuthority())
                || !first.getAuthority().equals(second.getAuthority())
        ) {
            return false;
        }
        try {
            java.util.List<String> a = first.getPathSegments();
            java.util.List<String> b = second.getPathSegments();
            if (a.size() != 4 || b.size() != 4) return false;
            if (!"audio".equals(a.get(1)) || !"media".equals(a.get(2))
                || !"audio".equals(b.get(1)) || !"media".equals(b.get(2))) return false;
            String firstVolume = a.get(0);
            String secondVolume = b.get(0);
            if ("external_primary".equals(firstVolume)) firstVolume = "external";
            if ("external_primary".equals(secondVolume)) secondVolume = "external";
            return firstVolume.equals(secondVolume)
                && ContentUris.parseId(first) == ContentUris.parseId(second);
        } catch (Exception ignored) {
            return false;
        }
    }

    private JSObject ringtoneResult(
        PluginCall call,
        Uri uri,
        boolean applied,
        String fallback
    ) {
        return new JSObject()
            .put("uri", uri == null ? "" : uri.toString())
            .put("applied", applied)
            .put("verified", applied)
            .put("contentVerified", uri != null)
            .put("fallback", fallback)
            .put("retainedRingtoneUris", new JSArray(previousRingtoneUris(call)));
    }

    private java.util.LinkedHashSet<String> previousRingtoneUris(PluginCall call) {
        java.util.LinkedHashSet<String> copies = new java.util.LinkedHashSet<>();
        String previous = call.getString("replaceRingtoneUri", "");
        if (previous != null && !previous.isEmpty()) copies.add(previous);
        JSArray previousCopies = call.getArray("replaceRingtoneUris", new JSArray());
        for (int index = 0; index < previousCopies.length(); index++) {
            String copy = previousCopies.optString(index, "");
            if (!copy.isEmpty()) copies.add(copy);
        }
        return copies;
    }

    private void completeRingtoneApply(
        PluginCall call,
        Uri uri,
        String method
    ) {
        boolean applied = isAppliedRingtone(uri);
        boolean replacedExisting = false;
        java.util.LinkedHashSet<String> retained = previousRingtoneUris(call);
        if (applied) {
            for (String previous : new java.util.ArrayList<>(retained)) {
                if (sameRingtoneUri(uri, resolveRingtoneUri(Uri.parse(previous)))) {
                    retained.remove(previous);
                    continue;
                }
                try {
                    if (deleteRingtoneUri(Uri.parse(previous))) {
                        retained.remove(previous);
                        replacedExisting = true;
                    }
                } catch (Exception ignored) {
                }
            }
        }
        JSObject response = ringtoneResult(call, uri, applied, method);
        response.put("retainedRingtoneUris", new JSArray(retained));
        response.put("replacedExisting", replacedExisting);
        call.resolve(response);
    }

    private void openRingtonePicker(
        PluginCall call,
        Uri destinationUri
    ) {
        call.getData().put("pendingRingtoneUri", destinationUri.toString());
        if (getActivity() == null) {
            call.resolve(ringtoneResult(call, destinationUri, false, "manual"));
            return;
        }
        getActivity().runOnUiThread(() -> {
            Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_RINGTONE);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "选择来电铃声");
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, destinationUri);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, false);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
            intent.setClipData(ClipData.newRawUri("ringtone", destinationUri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                startActivityForResult(call, intent, "ringtonePickerResult");
            } catch (Exception error) {
                call.resolve(ringtoneResult(call, destinationUri, false, "manual"));
            }
        });
    }

    @ActivityCallback
    private void ringtonePickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String rawUri = call.getData().optString("pendingRingtoneUri", "");
        Uri destinationUri = rawUri.isEmpty() ? null : Uri.parse(rawUri);
        new Thread(() -> {
            boolean cancelled = result == null || result.getResultCode() != Activity.RESULT_OK;
            Uri selectedUri = cancelled || result.getData() == null
                ? null
                : result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
            if (!cancelled && sameRingtoneUri(destinationUri, resolveRingtoneUri(selectedUri))) {
                applyDefaultRingtone(destinationUri);
                completeRingtoneApply(call, destinationUri, "picker");
                return;
            }
            // Some OEM pickers apply the choice themselves and do not return a picked URI.
            if (!cancelled && destinationUri != null && isAppliedRingtone(destinationUri)) {
                completeRingtoneApply(call, destinationUri, "picker");
                return;
            }
            JSObject response = ringtoneResult(call, destinationUri, false, "picker");
            response.put("pickerCancelled", cancelled);
            call.resolve(response);
        }, "MusicSquareRingtonePicker").start();
    }

    private void copyRingtoneBytes(InputStream input, OutputStream output) throws java.io.IOException {
        if (input == null || output == null) throw new java.io.IOException("无法读取所选歌曲");
        byte[] buffer = new byte[16384];
        int count;
        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        Intent intent = MusicPlaybackService.serviceIntent(getContext(), MusicPlaybackService.ACTION_VOLUME)
            .putExtra("volume", (float) call.getDouble("volume", 1d).doubleValue());
        sendPlaybackCommand(intent);
        call.resolve();
    }

    @PluginMethod
    public void updatePlayback(PluginCall call) {
        Long parsedLyricStartMs = readPositionMs(call, "lyricStartMs");
        Long parsedLyricEndMs = readPositionMs(call, "lyricEndMs");
        Intent intent = MusicPlaybackService.serviceIntent(getContext(), MusicPlaybackService.ACTION_UPDATE)
            .putExtra("title", call.getString("title", ""))
            .putExtra("artist", call.getString("artist", ""))
            .putExtra("lyric", call.getString("lyric", ""))
            .putExtra("nextLyric", call.getString("nextLyric", ""))
            .putExtra("lyricStartMs", parsedLyricStartMs == null ? 0L : parsedLyricStartMs)
            .putExtra("lyricEndMs", parsedLyricEndMs == null ? 0L : parsedLyricEndMs)
            .putExtra("lyricTimeline", call.getString("lyricTimeline", ""))
            .putExtra("playbackMode", call.getString("playbackMode", "list"))
            .putExtra("playing", call.getBoolean("playing", false));
        sendPlaybackCommand(intent);
        call.resolve();
    }

    @PluginMethod
    public void setPlaybackSettings(PluginCall call) {
        boolean keepAlive = call.getBoolean("keepAlive", true);
        boolean notificationLyrics = call.getBoolean("notificationLyrics", false);
        boolean floatingLyrics = call.getBoolean("floatingLyrics", false);
        int lyricUnplayedColor = parsePlaybackColor(
            call.getString("lyricUnplayedColor", call.getString("lyricColor1", "#9D98A0")),
            Color.rgb(157, 152, 160)
        );
        int lyricPlayedColor = parsePlaybackColor(
            call.getString("lyricPlayedColor", call.getString("lyricColor3", "#17151A")),
            Color.rgb(23, 21, 26)
        );
        getContext().getSharedPreferences(PLAYBACK_PREFS, Activity.MODE_PRIVATE).edit()
            .putBoolean("keepAlive", keepAlive)
            .putBoolean("notificationLyrics", notificationLyrics)
            .putBoolean("floatingLyrics", floatingLyrics)
            .putInt("lyricUnplayedColor", lyricUnplayedColor)
            .putInt("lyricPlayedColor", lyricPlayedColor)
            .apply();
        Intent intent = MusicPlaybackService.serviceIntent(getContext(), MusicPlaybackService.ACTION_SETTINGS)
            .putExtra("keepAlive", keepAlive)
            .putExtra("notificationLyrics", notificationLyrics)
            .putExtra("floatingLyrics", floatingLyrics)
            .putExtra("lyricUnplayedColor", lyricUnplayedColor)
            .putExtra("lyricPlayedColor", lyricPlayedColor);
        sendPlaybackCommand(intent);
        JSObject result = new JSObject();
        result.put("overlayPermission", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext()));
        call.resolve(result);
    }

    private int parsePlaybackColor(String value, int fallback) {
        try {
            return Color.parseColor(value) | 0xFF000000;
        } catch (IllegalArgumentException error) {
            return fallback;
        }
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < 33
            || ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        if (!granted && getActivity() != null) {
            ActivityCompat.requestPermissions(
                getActivity(),
                new String[] { android.Manifest.permission.POST_NOTIFICATIONS },
                NOTIFICATION_PERMISSION_REQUEST
            );
        }
        JSObject result = new JSObject();
        result.put("granted", granted);
        result.put("requested", !granted);
        call.resolve(result);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext())) {
            call.resolve(new JSObject().put("granted", true));
            return;
        }
        Intent packageIntent = new Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:" + getContext().getPackageName())
        );
        try {
            startActivityForResult(call, packageIntent, "overlayPermissionResult");
        } catch (Exception packageError) {
            try {
                startActivityForResult(
                    call,
                    new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
                    "overlayPermissionResult"
                );
            } catch (Exception fallbackError) {
                call.reject("无法打开悬浮窗权限设置", fallbackError);
            }
        }
    }

    @ActivityCallback
    private void overlayPermissionResult(PluginCall call, ActivityResult result) {
        JSObject response = new JSObject();
        response.put("granted", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext()));
        call.resolve(response);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        try {
            startActivityForResult(call, intent, "batteryOptimizationSettingsResult");
        } catch (Exception settingsError) {
            Intent appDetailsIntent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            try {
                startActivityForResult(call, appDetailsIntent, "batteryOptimizationSettingsResult");
            } catch (Exception fallbackError) {
                call.reject("无法打开省电设置", fallbackError);
            }
        }
    }

    @ActivityCallback
    private void batteryOptimizationSettingsResult(PluginCall call, ActivityResult result) {
        call.resolve(batteryOptimizationStatus());
    }

    private JSObject batteryOptimizationStatus() {
        PowerManager powerManager = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        boolean ignored = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || powerManager == null
            || powerManager.isIgnoringBatteryOptimizations(getContext().getPackageName());
        return new JSObject().put("ignoringOptimizations", ignored);
    }

    @PluginMethod
    public void getBatteryOptimizationStatus(PluginCall call) {
        call.resolve(batteryOptimizationStatus());
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        Intent state = MusicPlaybackService.getStateIntent(getContext());
        call.resolve(playbackStateFromIntent(state));
    }

    @PluginMethod
    public void getAppBuildInfo(PluginCall call) {
        JSObject info = new JSObject();
        try {
            PackageInfo packageInfo = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            info.put("versionName", packageInfo.versionName == null ? "" : packageInfo.versionName);
            info.put(
                "versionCode",
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? packageInfo.getLongVersionCode()
                    : packageInfo.versionCode
            );
        } catch (PackageManager.NameNotFoundException ignored) {
            info.put("versionName", "");
            info.put("versionCode", 0);
        }
        info.put("webAssetSha256", assetSha256("public/index.html"));
        call.resolve(info);
    }

    private String assetSha256(String assetPath) {
        try (InputStream input = getContext().getAssets().open(assetPath)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
            StringBuilder result = new StringBuilder();
            for (byte part : digest.digest()) result.append(String.format("%02x", part));
            return result.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    private JSObject playbackStateFromIntent(Intent intent) {
        JSObject state = new JSObject();
        state.put("title", intent.getStringExtra("title"));
        state.put("artist", intent.getStringExtra("artist"));
        state.put("trackUid", intent.getStringExtra("trackUid"));
        state.put("queueIndex", intent.getIntExtra("queueIndex", -1));
        state.put("queueSize", intent.getIntExtra("queueSize", 0));
        state.put("lyric", intent.getStringExtra("lyric"));
        state.put("nextLyric", intent.getStringExtra("nextLyric"));
        state.put("playbackMode", intent.getStringExtra("playbackMode"));
        state.put("playing", intent.getBooleanExtra("playing", false));
        state.put("ended", intent.getBooleanExtra("ended", false));
        state.put("position", intent.getLongExtra("position", 0L));
        state.put("duration", intent.getLongExtra("duration", 0L));
        if (intent.getBooleanExtra("seekAcknowledged", false)) {
            state.put("seekAcknowledged", true);
            state.put("seekId", intent.getStringExtra("seekId"));
        }
        if (intent.getBooleanExtra("seekFailed", false)) {
            state.put("seekFailed", true);
            state.put("seekId", intent.getStringExtra("seekId"));
        }
        if (intent.hasExtra("error")) state.put("error", intent.getStringExtra("error"));
        return state;
    }

    private void sendPlaybackCommand(String action) {
        sendPlaybackCommand(MusicPlaybackService.serviceIntent(getContext(), action));
    }

    private void sendPlaybackCommand(Intent intent) {
        if (!MusicPlaybackService.isRunning()) return;
        getContext().startService(intent);
    }

    @PluginMethod
    public void chooseDownloadFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "folderPickerResult");
    }

    @ActivityCallback
    private void folderPickerResult(PluginCall call, ActivityResult result) {
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject canceled = new JSObject();
            canceled.put("cancelled", true);
            call.resolve(canceled);
            return;
        }

        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            call.reject("未能读取所选文件夹");
            return;
        }

        int grantFlags = result.getData().getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, grantFlags);
        } catch (SecurityException error) {
            call.reject("无法保存文件夹访问权限", error);
            return;
        }

        String name = queryTreeName(treeUri);
        getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE)
            .edit()
            .putString(TREE_URI, treeUri.toString())
            .putString(TREE_NAME, name)
            .apply();

        new Thread(() -> {
            try {
                JSArray files = new JSArray();
                int[] scanned = { 0 };
                scanLocalMusicFolder(
                    treeUri,
                    DocumentsContract.getTreeDocumentId(treeUri),
                    "",
                    0,
                    files,
                    scanned
                );
                JSObject response = new JSObject();
                response.put("name", name);
                response.put("files", files);
                response.put("scanned", scanned[0]);
                call.resolve(response);
            } catch (Exception error) {
                call.reject("扫描所选目录失败：" + (error.getMessage() == null ? "请重试" : error.getMessage()), error);
            }
        }, "MusicSquareDownloadFolderScan").start();
    }

    @PluginMethod
    public void getDownloadFolderName(PluginCall call) {
        SharedPreferences preferences = getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
        String selected = preferences.getString(TREE_NAME, null);
        JSObject response = new JSObject();
        response.put("name", selected != null ? selected : defaultFolderName());
        call.resolve(response);
    }

    @PluginMethod
    public void downloadAudio(PluginCall call) {
        String source = call.getString("url");
        String requestedName = call.getString("fileName");
        JSObject headers = call.getObject("headers");
        if (source == null || !(source.startsWith("https://") || source.startsWith("http://"))) {
            call.reject("无效的音乐下载地址");
            return;
        }

        new Thread(() -> downloadToStorage(call, source, requestedName, headers), "MusicSquareDownload").start();
    }

    private void downloadToStorage(PluginCall call, String source, String requestedName, JSObject headers) {
        HttpURLConnection connection = null;
        Uri outputUri = null;
        File outputFile = null;
        boolean mediaStorePending = false;
        try {
            connection = (HttpURLConnection) new URL(source).openConnection();
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "MusicSquare/1.0 Android");
            if (headers != null) {
                java.util.Iterator<String> names = headers.keys();
                while (names.hasNext()) {
                    String name = names.next();
                    if (name == null || name.isEmpty()) continue;
                    String lower = name.toLowerCase(java.util.Locale.ROOT);
                    if (lower.equals("host") || lower.equals("content-length")
                        || lower.equals("connection") || lower.equals("transfer-encoding")) continue;
                    String value = headers.optString(name, "");
                    if (!value.isEmpty()) connection.setRequestProperty(name, value);
                }
            }
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new java.io.IOException("服务器返回 HTTP " + status);
            }

            String mime = connection.getContentType();
            if (mime != null && mime.contains(";")) mime = mime.substring(0, mime.indexOf(';')).trim();
            if (mime == null || !mime.startsWith("audio/")) mime = "audio/mpeg";
            String fileName = resolveFileName(requestedName, source, mime);
            SharedPreferences preferences = getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
            String treeValue = preferences.getString(TREE_URI, null);
            OutputStream output;

            if (treeValue != null) {
                Uri treeUri = Uri.parse(treeValue);
                String rootId = DocumentsContract.getTreeDocumentId(treeUri);
                Uri rootUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootId);
                outputUri = DocumentsContract.createDocument(getContext().getContentResolver(), rootUri, mime, fileName);
                if (outputUri == null) throw new java.io.IOException("无法在所选文件夹创建文件");
                output = getContext().getContentResolver().openOutputStream(outputUri, "w");
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/MusicSquare");
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                outputUri = getContext().getContentResolver().insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values);
                if (outputUri == null) throw new java.io.IOException("无法创建下载文件");
                mediaStorePending = true;
                output = getContext().getContentResolver().openOutputStream(outputUri, "w");
            } else {
                File musicDir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_MUSIC), "MusicSquare");
                if (!musicDir.exists() && !musicDir.mkdirs()) throw new java.io.IOException("无法创建音乐目录");
                outputFile = new File(musicDir, fileName);
                output = new FileOutputStream(outputFile);
            }

            if (output == null) throw new java.io.IOException("无法打开下载文件");
            try (InputStream input = connection.getInputStream(); OutputStream stream = output) {
                byte[] buffer = new byte[32768];
                int count;
                while ((count = input.read(buffer)) != -1) stream.write(buffer, 0, count);
                stream.flush();
            }

            if (mediaStorePending && outputUri != null) {
                ContentValues ready = new ContentValues();
                ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContext().getContentResolver().update(outputUri, ready, null, null);
            }

            JSObject response = new JSObject();
            response.put("name", fileName);
            response.put("uri", outputUri != null ? outputUri.toString() : Uri.fromFile(outputFile).toString());
            call.resolve(response);
        } catch (Exception error) {
            if (outputUri != null) getContext().getContentResolver().delete(outputUri, null, null);
            if (outputFile != null && outputFile.exists()) outputFile.delete();
            call.reject("下载失败：" + (error.getMessage() == null ? "请稍后重试" : error.getMessage()), error);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String resolveFileName(String requestedName, String source, String mime) {
        String name = requestedName == null || requestedName.trim().isEmpty() ? "music" : requestedName.trim();
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (name.length() > 100) name = name.substring(0, 100);
        if (!name.matches("(?i).+\\.(mp3|m4a|flac|wav|ogg|aac|opus|wma|mp4|aiff|ape)$")) {
            String extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
            if (extension == null || extension.isEmpty()) {
                String path = Uri.parse(source).getLastPathSegment();
                extension = MimeTypeMap.getFileExtensionFromUrl(path == null ? "" : path);
            }
            name += "." + (extension == null || extension.isEmpty() ? "mp3" : extension);
        }
        return name;
    }

    private String queryTreeName(Uri treeUri) {
        Uri documentUri = DocumentsContract.buildDocumentUriUsingTree(
            treeUri,
            DocumentsContract.getTreeDocumentId(treeUri)
        );
        try (Cursor cursor = getContext().getContentResolver().query(
            documentUri,
            new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME },
            null,
            null,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
        } catch (Exception ignored) {
        }
        return "已选择文件夹";
    }

    private String defaultFolderName() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? "音乐/MusicSquare" : "应用音乐目录";
    }
}

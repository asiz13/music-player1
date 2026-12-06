package com.charlespikachu.musicsquare;

import android.app.Activity;
import android.app.Service;
import android.app.PendingIntent;
import android.content.Context;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.Spannable;
import android.text.SpannableStringBuilder;
import android.text.style.ReplacementSpan;
import android.util.Log;
import android.view.Choreographer;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import androidx.media3.session.DefaultMediaNotificationProvider;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MusicPlaybackService extends MediaSessionService {
    private static final String TAG = "MusicPlaybackService";
    static final String ACTION_PLAY = "com.charlespikachu.musicsquare.PLAY";
    static final String ACTION_PAUSE = "com.charlespikachu.musicsquare.PAUSE";
    static final String ACTION_RESUME = "com.charlespikachu.musicsquare.RESUME";
    static final String ACTION_SEEK = "com.charlespikachu.musicsquare.SEEK";
    static final String ACTION_QUEUE = "com.charlespikachu.musicsquare.QUEUE";
    static final String ACTION_VOLUME = "com.charlespikachu.musicsquare.VOLUME";
    static final String ACTION_STOP = "com.charlespikachu.musicsquare.STOP";
    static final String ACTION_UPDATE = "com.charlespikachu.musicsquare.UPDATE";
    static final String ACTION_SETTINGS = "com.charlespikachu.musicsquare.SETTINGS";
    static final String ACTION_VISIBILITY = "com.charlespikachu.musicsquare.VISIBILITY";
    static final String ACTION_STATE = "com.charlespikachu.musicsquare.PLAYBACK_STATE";
    static final String ACTION_FLOATING_COMMAND = "com.charlespikachu.musicsquare.FLOATING_COMMAND";

    private static volatile boolean running;
    private static volatile String currentTitle = "";
    private static volatile String currentArtist = "";
    private static volatile String currentTrackUid = "";
    private static volatile int currentQueueIndex = -1;
    private static volatile int currentQueueSize;
    private static volatile String currentLyric = "";
    private static volatile String currentNextLyric = "";
    private static volatile String currentPlaybackMode = "list";
    private static volatile boolean currentPlaying;
    private static volatile boolean currentEnded;
    private static volatile long currentPosition;
    private static volatile long currentDuration;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private DefaultHttpDataSource.Factory httpDataSourceFactory;
    private MediaSession mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private AudioManager.OnAudioFocusChangeListener focusListener;
    private FrameLayout overlayView;
    private LinearLayout overlayExpandedPanel;
    private LinearLayout overlayLyricsBlock;
    private LinearLayout overlayControlsRow;
    private ImageButton overlayCollapsedButton;
    private TextView overlayCurrentView;
    private TextView overlayNextView;
    private ImageButton overlayPlayButton;
    private ImageButton overlayModeButton;
    private WindowManager.LayoutParams overlayParams;
    private WindowManager windowManager;
    private boolean keepAlive = true;
    private boolean notificationLyrics;
    private boolean floatingLyrics;
    private static volatile boolean appVisible = true;
    private static volatile MusicPlaybackService activeInstance;
    private boolean resumeAfterTransientFocusLoss;
    private float volumeBeforeDuck = 1f;
    private String lyricText = "";
    private String nextLyricText = "";
    private String lyricTimelineJson = "";
    private List<OverlayLyricLine> overlayLyricLines = Collections.emptyList();
    private String playbackMode = "list";
    private int overlayFontSp = 17;
    private int overlayLyricUnplayedColor = Color.rgb(157, 152, 160);
    private int overlayLyricPlayedColor = Color.rgb(23, 21, 26);
    private boolean overlayCollapsed;
    private boolean overlayControlsVisible;
    private int overlayRenderedLineIndex = -1;
    private float overlayRenderedProgressBucket = -1f;
    private long overlayFrameAnchorNanos = 0L;
    private long overlayFrameAnchorPositionMs = 0L;
    private long overlayLastFrameActualPositionMs = -1L;
    private List<OverlayLyricProgressSpan> overlayCurrentCharSpans = Collections.emptyList();
    private String overlayRenderedCurrentText = "";
    private String overlayRenderedNextText = "";
    private Boolean overlayRenderedPlaying;
    private String overlayRenderedMode = "";
    private MediaItem currentMediaItem;
    private final Map<String, NativeQueueTrack> nativeQueueTracks = new LinkedHashMap<>();
    private int nativeQueueSize;
    private int consecutivePlaybackErrors;
    private Choreographer choreographer;
    private String pendingSeekId = "";
    private long pendingSeekTarget = -1L;
    private long pendingSeekRequestedAt;
    private boolean pendingSeekResume;
    private boolean pendingSeekFallbackTried;
    private Runnable pendingSeekVerification;
    private final BroadcastReceiver screenReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            syncStateTicker();
            updateOverlay();
        }
    };

    private static final int STATE_TICK_MS = 250;
    private static final int OVERLAY_CURRENT_MAX_LINES = 3;
    private static final int OVERLAY_NEXT_MAX_LINES = 2;
    private static final int OVERLAY_NEXT_COLOR = 0xB3FFFFFF;
    private static final float OVERLAY_PROGRESS_EPSILON = 0.00005f;
    private static final float OVERLAY_GRADIENT_FEATHER_RATIO = 0.18f;
    private static final long OVERLAY_POSITION_RESYNC_MS = 90L;
    private static final String PLAYBACK_NOTIFICATION_CHANNEL_ID = "music_square_playback";

    private static final class OverlayLyricChar {
        final String text;
        final long startMs;
        final long endMs;

        OverlayLyricChar(String text, long startMs, long endMs) {
            this.text = text == null ? "" : text;
            this.startMs = Math.max(0L, startMs);
            this.endMs = Math.max(this.startMs, endMs);
        }
    }

    private static final class OverlayLyricProgressSpan extends ReplacementSpan {
        private final String text;
        private final int unplayedColor;
        private final int playedColor;
        private final Paint fillPaint = new Paint();
        private final Paint gradientPaint = new Paint();
        private LinearGradient transitionShader;
        private float transitionShaderWidth = -1f;
        private float progress;

        OverlayLyricProgressSpan(
            String text,
            float progress,
            int unplayedColor,
            int playedColor
        ) {
            this.text = text == null ? "" : text;
            this.progress = Math.max(0f, Math.min(1f, progress));
            this.unplayedColor = unplayedColor;
            this.playedColor = playedColor;
        }

        boolean setProgress(float nextProgress) {
            float safeProgress = Math.max(0f, Math.min(1f, nextProgress));
            if (Math.abs(progress - safeProgress) < OVERLAY_PROGRESS_EPSILON) return false;
            progress = safeProgress;
            return true;
        }

        @Override
        public int getSize(Paint paint, CharSequence source, int start, int end, Paint.FontMetricsInt fm) {
            if (fm != null) fm.set(paint.getFontMetricsInt());
            return Math.max(1, (int) Math.ceil(paint.measureText(text)));
        }

        @Override
        public void draw(
            Canvas canvas,
            CharSequence source,
            int start,
            int end,
            float x,
            int top,
            int y,
            int bottom,
            Paint paint
        ) {
            float textWidth = paint.measureText(text);
            if (textWidth <= 0f) return;
            fillPaint.set(paint);
            fillPaint.setShader(null);
            if (progress <= 0f) {
                fillPaint.setColor(unplayedColor);
                canvas.drawText(text, x, y, fillPaint);
                return;
            } else if (progress >= 1f) {
                fillPaint.setColor(playedColor);
                canvas.drawText(text, x, y, fillPaint);
                return;
            }
            float feather = Math.max(
                1.4f,
                Math.min(textWidth * 0.49f, textWidth * OVERLAY_GRADIENT_FEATHER_RATIO)
            );
            float boundary = x + textWidth * progress;
            float bandStart = Math.max(x, boundary - feather);
            float bandEnd = Math.min(x + textWidth, boundary + feather);

            fillPaint.setColor(unplayedColor);
            canvas.drawText(text, x, y, fillPaint);
            if (bandStart > x) {
                canvas.save();
                canvas.clipRect(x, top, bandStart, bottom);
                fillPaint.setColor(playedColor);
                canvas.drawText(text, x, y, fillPaint);
                canvas.restore();
            }
            if (bandEnd > bandStart) {
                float shaderWidth = feather * 2f;
                if (transitionShader == null ||
                    Math.abs(transitionShaderWidth - shaderWidth) > 0.01f) {
                    transitionShader = new LinearGradient(
                        0f,
                        0f,
                        shaderWidth,
                        0f,
                        new int[] { playedColor, unplayedColor },
                        null,
                        Shader.TileMode.CLAMP
                    );
                    transitionShaderWidth = shaderWidth;
                }
                gradientPaint.set(paint);
                gradientPaint.setShader(transitionShader);
                canvas.save();
                canvas.clipRect(bandStart, top, bandEnd, bottom);
                canvas.translate(bandStart, 0f);
                canvas.drawText(text, x - bandStart, y, gradientPaint);
                canvas.restore();
            }
        }
    }

    private static final class OverlayLyricLine {
        final long timeMs;
        final long endMs;
        final String text;
        final List<OverlayLyricChar> chars;

        OverlayLyricLine(long timeMs, long endMs, String text, List<OverlayLyricChar> chars) {
            this.timeMs = Math.max(0L, timeMs);
            this.endMs = Math.max(this.timeMs, endMs);
            this.text = text == null ? "" : text;
            this.chars = chars == null ? Collections.emptyList() : chars;
        }
    }

    private static final class NativeQueueTrack {
        final String uid;
        final String title;
        final String artist;
        final String lyric;
        final String lyricTimeline;

        NativeQueueTrack(
            String uid,
            String title,
            String artist,
            String lyric,
            String lyricTimeline
        ) {
            this.uid = uid == null ? "" : uid;
            this.title = title == null ? "" : title;
            this.artist = artist == null ? "" : artist;
            this.lyric = lyric == null ? "" : lyric;
            this.lyricTimeline = lyricTimeline == null ? "" : lyricTimeline;
        }
    }

    private final Runnable stateTicker = new Runnable() {
        @Override
        public void run() {
            if (shouldTickState()) {
                broadcastState();
                handler.postDelayed(this, STATE_TICK_MS);
            }
        }
    };

    private final Choreographer.FrameCallback overlayFrameCallback = new Choreographer.FrameCallback() {
        @Override
        public void doFrame(long frameTimeNanos) {
            if (
                overlayView == null
                    || player == null
                    || !player.isPlaying()
                    || !isScreenInteractive()
                    || overlayCollapsed
                    || overlayLyricLines.isEmpty()
            ) {
                return;
            }
            updateOverlayContent(overlayFramePositionMs(frameTimeNanos));
            choreographer.postFrameCallback(this);
        }
    };

    public static boolean isRunning() {
        return running;
    }

    public static void setActivityVisible(boolean visible) {
        appVisible = visible;
        MusicPlaybackService service = activeInstance;
        if (service != null) service.handler.post(() -> {
            if (activeInstance != service) return;
            service.syncStateTicker();
            service.updateOverlay();
            if (visible) service.broadcastState();
        });
    }

    public static Intent serviceIntent(Context context, String action) {
        return new Intent(context, MusicPlaybackService.class).setAction(action);
    }

    public static Intent visibilityIntent(Context context, boolean visible) {
        return serviceIntent(context, ACTION_VISIBILITY).putExtra("visible", visible);
    }

    public static Intent getStateIntent(Context context) {
        return new Intent(ACTION_STATE).setPackage(context.getPackageName())
            .putExtra("title", currentTitle)
            .putExtra("artist", currentArtist)
            .putExtra("trackUid", currentTrackUid)
            .putExtra("queueIndex", currentQueueIndex)
            .putExtra("queueSize", currentQueueSize)
            .putExtra("lyric", currentLyric)
            .putExtra("nextLyric", currentNextLyric)
            .putExtra("playbackMode", currentPlaybackMode)
            .putExtra("playing", currentPlaying)
            .putExtra("ended", currentEnded)
            .putExtra("position", currentPosition)
            .putExtra("duration", currentDuration);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        activeInstance = this;
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        choreographer = Choreographer.getInstance();
        IntentFilter screenFilter = new IntentFilter(Intent.ACTION_SCREEN_ON);
        screenFilter.addAction(Intent.ACTION_SCREEN_OFF);
        ContextCompat.registerReceiver(this, screenReceiver, screenFilter, ContextCompat.RECEIVER_NOT_EXPORTED);

        androidx.media3.common.AudioAttributes mediaAudioAttributes =
            new androidx.media3.common.AudioAttributes.Builder()
                .setUsage(androidx.media3.common.C.USAGE_MEDIA)
                .setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        httpDataSourceFactory = new DefaultHttpDataSource.Factory()
            .setUserAgent("MusicSquare/1.0 Android")
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(20000)
            .setAllowCrossProtocolRedirects(true);
        DefaultDataSource.Factory dataSourceFactory =
            new DefaultDataSource.Factory(this, httpDataSourceFactory);
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(30000, 120000, 2500, 5000)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build();
        DefaultMediaNotificationProvider notificationProvider =
            new DefaultMediaNotificationProvider.Builder(this)
                .setChannelId(PLAYBACK_NOTIFICATION_CHANNEL_ID)
                .setChannelName(R.string.app_name)
                .build();
        notificationProvider.setSmallIcon(R.drawable.ic_stat_music);
        setMediaNotificationProvider(notificationProvider);
        readSettings();
        player = new ExoPlayer.Builder(this)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSourceFactory))
            .build();
        player.setAudioAttributes(mediaAudioAttributes, false);
        player.setHandleAudioBecomingNoisy(true);
        player.setWakeMode(androidx.media3.common.C.WAKE_MODE_NETWORK);
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                currentPlaying = isPlaying;
                updateOverlay();
                broadcastState();
                syncStateTicker();
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                currentEnded = playbackState == Player.STATE_ENDED;
                if (playbackState == Player.STATE_READY) consecutivePlaybackErrors = 0;
                updateOverlay();
                broadcastState();
            }

            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (mediaItem == null) return;
                int index = player == null ? -1 : player.getCurrentMediaItemIndex();
                currentQueueIndex = index;
                currentQueueSize = nativeQueueSize;
                NativeQueueTrack queued = nativeQueueTracks.get(mediaItem.mediaId);
                if (queued != null) {
                    applyNativeQueueTrack(queued);
                } else if (mediaItem.mediaMetadata.title != null) {
                    currentTrackUid = mediaItem.mediaId == null ? "" : mediaItem.mediaId;
                    currentTitle = mediaItem.mediaMetadata.title.toString();
                    currentArtist = mediaItem.mediaMetadata.artist == null
                        ? ""
                        : mediaItem.mediaMetadata.artist.toString();
                }
                currentEnded = false;
                updateOverlay();
                broadcastState();
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                Intent failed = getStateIntent(MusicPlaybackService.this)
                    .putExtra("error", error.getErrorCodeName());
                sendBroadcast(failed);
                if (player != null && player.getPlayWhenReady() && player.getMediaItemCount() > 1) {
                    int count = player.getMediaItemCount();
                    if (consecutivePlaybackErrors < count) {
                        consecutivePlaybackErrors++;
                        int nextIndex = (player.getCurrentMediaItemIndex() + 1) % count;
                        player.seekToDefaultPosition(nextIndex);
                        player.prepare();
                        player.play();
                    }
                }
            }
        });
        Intent launchIntent = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingIntentFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingIntentFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent sessionActivity = PendingIntent.getActivity(
            this,
            1001,
            launchIntent,
            pendingIntentFlags
        );
        mediaSession = new MediaSession.Builder(this, player)
            .setSessionActivity(sessionActivity)
            .setPeriodicPositionUpdateEnabled(true)
            .build();
        updateNotificationPolicy();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        super.onStartCommand(intent, flags, startId);
        if (player == null) return Service.START_NOT_STICKY;
        if (intent == null) {
            return keepAlive ? Service.START_STICKY : Service.START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_PLAY.equals(action)) {
            String url = intent.getStringExtra("url");
            if (url != null && !url.isEmpty() && requestAudioFocus()) {
                stopProgressTasks();
                clearPendingSeek();
                currentEnded = false;
                consecutivePlaybackErrors = 0;
                currentTitle = intent.getStringExtra("title") == null ? "" : intent.getStringExtra("title");
                currentArtist = intent.getStringExtra("artist") == null ? "" : intent.getStringExtra("artist");
                currentTrackUid = intent.getStringExtra("trackUid") == null
                    ? ""
                    : intent.getStringExtra("trackUid");
                nativeQueueTracks.clear();
                nativeQueueSize = 0;
                currentQueueIndex = -1;
                currentQueueSize = 0;
                Map<String, String> requestHeaders = parseRequestHeaders(intent.getStringExtra("headers"));
                httpDataSourceFactory.setDefaultRequestProperties(requestHeaders);
                lyricText = "";
                currentLyric = "";
                nextLyricText = "";
                currentNextLyric = "";
                lyricTimelineJson = "";
                overlayLyricLines = Collections.emptyList();
                overlayRenderedLineIndex = -1;
                overlayRenderedProgressBucket = -1;
                MediaItem item = createMediaItem(Uri.parse(url), currentTitle, currentArtist, "");
                currentMediaItem = item;
                player.setMediaItem(item);
                long position = Math.max(0L, intent.getLongExtra("position", 0L));
                if (position > 0) player.seekTo(position);
                player.prepare();
                player.play();
                broadcastState();
            } else {
                Intent failed = getStateIntent(this).putExtra("error", "音频焦点不可用或地址无效");
                sendBroadcast(failed);
            }
        } else if (ACTION_PAUSE.equals(action)) {
            if (pendingSeekTarget >= 0L) pendingSeekResume = false;
            player.pause();
            abandonAudioFocus();
        } else if (ACTION_STOP.equals(action)) {
            stopProgressTasks();
            clearPendingSeek();
            player.stop();
            player.clearMediaItems();
            abandonAudioFocus();
            currentTitle = "";
            currentArtist = "";
            currentTrackUid = "";
            currentQueueIndex = -1;
            currentQueueSize = 0;
            nativeQueueTracks.clear();
            nativeQueueSize = 0;
            currentLyric = "";
            currentNextLyric = "";
            lyricTimelineJson = "";
            overlayLyricLines = Collections.emptyList();
            overlayRenderedLineIndex = -1;
            overlayRenderedProgressBucket = -1;
            currentMediaItem = null;
            consecutivePlaybackErrors = 0;
            httpDataSourceFactory.setDefaultRequestProperties(new LinkedHashMap<>());
            currentPosition = 0;
            currentDuration = 0;
            stopSelf();
        } else if (ACTION_RESUME.equals(action)) {
            if (requestAudioFocus()) {
                if (pendingSeekTarget >= 0L) pendingSeekResume = true;
                player.play();
            }
        } else if (ACTION_SEEK.equals(action)) {
            String seekId = intent.getStringExtra("seekId");
            long targetPosition = Math.max(0L, intent.getLongExtra("position", 0L));
            requestPlayerSeek(seekId, targetPosition);
        } else if (ACTION_QUEUE.equals(action)) {
            applyPlaybackQueue(
                intent.getStringExtra("queue"),
                intent.getIntExtra("index", 0),
                intent.getStringExtra("playMode"),
                intent.getBooleanExtra("append", false)
            );
        } else if (ACTION_VOLUME.equals(action)) {
            player.setVolume(Math.max(0f, Math.min(1f, intent.getFloatExtra("volume", 1f))));
        } else if (ACTION_UPDATE.equals(action)) {
            updateCurrentMetadata(intent);
        } else if (ACTION_SETTINGS.equals(action)) {
            keepAlive = intent.getBooleanExtra("keepAlive", true);
            notificationLyrics = intent.getBooleanExtra("notificationLyrics", false);
            floatingLyrics = intent.getBooleanExtra("floatingLyrics", false);
            int requestedUnplayedColor = intent.getIntExtra(
                "lyricUnplayedColor",
                intent.getIntExtra("lyricColor1", overlayLyricUnplayedColor)
            );
            int requestedPlayedColor = intent.getIntExtra(
                "lyricPlayedColor",
                intent.getIntExtra("lyricColor3", overlayLyricPlayedColor)
            );
            requestedUnplayedColor = normalizeOverlayLyricUnplayedColor(requestedUnplayedColor);
            requestedPlayedColor = normalizeOverlayLyricPlayedColor(requestedPlayedColor);
            if (
                requestedUnplayedColor != overlayLyricUnplayedColor
                    || requestedPlayedColor != overlayLyricPlayedColor
            ) {
                overlayLyricUnplayedColor = requestedUnplayedColor;
                overlayLyricPlayedColor = requestedPlayedColor;
                overlayRenderedLineIndex = -1;
                overlayRenderedProgressBucket = -1;
            }
            updateNotificationPolicy();
            updateCurrentMetadata(intent);
            updateOverlay();
        } else if (ACTION_VISIBILITY.equals(action)) {
            appVisible = intent.getBooleanExtra("visible", true);
            syncStateTicker();
            updateOverlay();
            if (appVisible) broadcastState();
        }
        return keepAlive ? Service.START_STICKY : Service.START_NOT_STICKY;
    }

    private void applyPlaybackQueue(
        String rawQueue,
        int requestedIndex,
        String requestedMode,
        boolean append
    ) {
        if (player == null || rawQueue == null || rawQueue.isEmpty()) return;
        List<NativeQueueTrack> tracks = new ArrayList<>();
        List<MediaSource> sources = new ArrayList<>();
        try {
            JSONArray rows = new JSONArray(rawQueue);
            for (int index = 0; index < rows.length(); index++) {
                JSONObject row = rows.optJSONObject(index);
                if (row == null) continue;
                String url = row.optString("url", "").trim();
                Uri uri = Uri.parse(url);
                String scheme = uri.getScheme();
                if (scheme == null || !(
                    "http".equalsIgnoreCase(scheme)
                        || "https".equalsIgnoreCase(scheme)
                        || "content".equalsIgnoreCase(scheme)
                        || "file".equalsIgnoreCase(scheme)
                )) continue;
                NativeQueueTrack track = new NativeQueueTrack(
                    row.optString("uid", ""),
                    row.optString("title", ""),
                    row.optString("artist", ""),
                    row.optString("lyric", ""),
                    row.optString("lyricTimeline", "")
                );
                MediaItem.Builder item = new MediaItem.Builder()
                    .setMediaId(track.uid)
                    .setUri(uri)
                    .setMediaMetadata(
                        new MediaMetadata.Builder()
                            .setTitle(track.title)
                            .setDisplayTitle(track.title)
                            .setArtist(track.artist)
                            .setSubtitle(notificationLyrics ? track.lyric : "")
                            .build()
                    );
                tracks.add(track);
                sources.add(createQueueMediaSource(item.build(), row.optString("headers", "{}")));
            }
        } catch (Exception error) {
            Log.w(TAG, "Unable to parse native playback queue", error);
            return;
        }
        if (sources.isEmpty()) return;

        if ("list".equals(requestedMode) || "single".equals(requestedMode)
            || "shuffle".equals(requestedMode)) {
            playbackMode = requestedMode;
        }
        if (append) {
            for (NativeQueueTrack track : tracks) {
                if (!track.uid.isEmpty()) nativeQueueTracks.put(track.uid, track);
            }
            nativeQueueSize += sources.size();
            currentQueueSize = nativeQueueSize;
            player.addMediaSources(sources);
            applyPlaybackMode();
            if (player.getPlayWhenReady() && requestAudioFocus()) player.play();
            broadcastState();
            return;
        }

        int index = Math.max(0, Math.min(requestedIndex, sources.size() - 1));
        if (!currentTrackUid.isEmpty()) {
            for (int trackIndex = 0; trackIndex < tracks.size(); trackIndex++) {
                if (currentTrackUid.equals(tracks.get(trackIndex).uid)) {
                    index = trackIndex;
                    break;
                }
            }
        }
        boolean preserveCurrent = player.getMediaItemCount() > 0
            && tracks.get(index).uid.equals(currentTrackUid);
        long position = preserveCurrent ? Math.max(0L, player.getCurrentPosition()) : 0L;
        boolean wasPlaying = player.isPlaying();

        nativeQueueTracks.clear();
        for (NativeQueueTrack track : tracks) {
            if (!track.uid.isEmpty()) nativeQueueTracks.put(track.uid, track);
        }
        nativeQueueSize = sources.size();
        currentQueueSize = nativeQueueSize;
        currentQueueIndex = index;
        player.setMediaSources(sources, index, position);
        applyPlaybackMode();
        player.prepare();
        if (wasPlaying && requestAudioFocus()) player.play();
        applyNativeQueueTrack(tracks.get(index));
        broadcastState();
    }

    private MediaSource createQueueMediaSource(MediaItem item, String rawHeaders) {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setUserAgent("MusicSquare/1.0 Android")
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(20000)
            .setAllowCrossProtocolRedirects(true);
        Map<String, String> headers = parseRequestHeaders(rawHeaders);
        if (!headers.isEmpty()) http.setDefaultRequestProperties(headers);
        DefaultDataSource.Factory data = new DefaultDataSource.Factory(this, http);
        return new DefaultMediaSourceFactory(data).createMediaSource(item);
    }

    private void applyPlaybackMode() {
        if (player == null) return;
        player.setRepeatMode("single".equals(playbackMode)
            ? Player.REPEAT_MODE_ONE
            : Player.REPEAT_MODE_ALL);
        player.setShuffleModeEnabled("shuffle".equals(playbackMode));
        currentPlaybackMode = playbackMode;
    }

    private void applyNativeQueueTrack(NativeQueueTrack track) {
        currentTrackUid = track.uid;
        currentTitle = track.title;
        currentArtist = track.artist;
        lyricText = track.lyric;
        currentLyric = notificationLyrics ? track.lyric : "";
        lyricTimelineJson = track.lyricTimeline;
        overlayLyricLines = parseOverlayLyricTimeline(track.lyricTimeline);
        nextLyricText = "";
        currentNextLyric = "";
        overlayRenderedLineIndex = -1;
        overlayRenderedProgressBucket = -1;
        resetOverlayFrameClock();
    }

    private boolean seekNativeQueue(int direction) {
        if (player == null || player.getMediaItemCount() <= 1 || "single".equals(playbackMode)) return false;
        if (direction < 0) player.seekToPreviousMediaItem();
        else player.seekToNextMediaItem();
        return true;
    }

    private boolean isScreenInteractive() {
        PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
        return powerManager == null || powerManager.isInteractive();
    }

    private boolean shouldTickState() {
        return running && player != null && player.isPlaying() && appVisible && isScreenInteractive();
    }

    private void syncStateTicker() {
        handler.removeCallbacks(stateTicker);
        if (shouldTickState()) handler.post(stateTicker);
    }

    private void stopProgressTasks() {
        handler.removeCallbacks(stateTicker);
        if (choreographer != null) choreographer.removeFrameCallback(overlayFrameCallback);
    }

    private void requestPlayerSeek(String seekId, long targetPosition) {
        if (player == null) return;
        clearPendingSeek();
        String normalizedSeekId = seekId == null || seekId.isEmpty()
            ? "service-" + SystemClock.elapsedRealtime()
            : seekId;
        long duration = player.getDuration();
        long safeTarget = Math.max(0L, targetPosition);
        if (duration > 0L) safeTarget = Math.min(safeTarget, duration);
        pendingSeekId = normalizedSeekId;
        pendingSeekTarget = safeTarget;
        pendingSeekRequestedAt = SystemClock.elapsedRealtime();
        pendingSeekResume = player.isPlaying() || player.getPlayWhenReady();
        pendingSeekFallbackTried = false;
        resetOverlayFrameClock();
        boolean seekable = player.isCurrentMediaItemSeekable();
        MediaItem activeItem = currentMediaItem != null ? currentMediaItem : player.getCurrentMediaItem();
        Uri activeUri = activeItem == null || activeItem.localConfiguration == null
            ? null
            : activeItem.localConfiguration.uri;
        String scheme = activeUri == null ? "" : activeUri.getScheme();
        Log.i(
            TAG,
            "seek requested id=" + normalizedSeekId
                + " target=" + safeTarget
                + " seekable=" + seekable
                + " scheme=" + scheme
                + " route=player-seek"
                + " resume=" + pendingSeekResume
        );
        overlayRenderedProgressBucket = -1;
        currentEnded = false;
        player.seekTo(safeTarget);
        player.setPlayWhenReady(pendingSeekResume);
        updateOverlayContent();
        scheduleSeekVerification(normalizedSeekId, 900L);
        broadcastState();
    }

    private void scheduleSeekVerification(String seekId, long delayMs) {
        if (pendingSeekVerification != null) handler.removeCallbacks(pendingSeekVerification);
        pendingSeekVerification = () -> verifyPendingSeek(seekId);
        handler.postDelayed(pendingSeekVerification, delayMs);
    }

    private void verifyPendingSeek(String seekId) {
        if (player == null || seekId == null || !seekId.equals(pendingSeekId)) return;
        long elapsed = Math.max(0L, SystemClock.elapsedRealtime() - pendingSeekRequestedAt);
        int playbackState = player.getPlaybackState();
        if (playbackState == Player.STATE_BUFFERING || playbackState == Player.STATE_IDLE) {
            if (elapsed < 12000L) {
                scheduleSeekVerification(seekId, 300L);
                return;
            }
            failPendingSeek("Timed out waiting for the requested position");
            return;
        }
        long actualPosition = Math.max(0L, player.getCurrentPosition());
        long expectedPosition = pendingSeekTarget
            + (pendingSeekResume && player.isPlaying() ? elapsed : 0L);
        long toleranceMs = 1200L;
        boolean reachedTarget = Math.abs(actualPosition - pendingSeekTarget) <= toleranceMs;
        boolean followingTarget = Math.abs(actualPosition - expectedPosition) <= toleranceMs;
        Log.i(
            TAG,
            "seek verify id=" + seekId
                + " target=" + pendingSeekTarget
                + " actual=" + actualPosition
                + " fallback=" + pendingSeekFallbackTried
        );
        if (reachedTarget || followingTarget) {
            completePendingSeek(actualPosition);
        } else if (!pendingSeekFallbackTried && pendingSeekTarget > 250L) {
            beginPendingSeekFallback();
        } else {
            failPendingSeek("ExoPlayer did not move to the requested position");
        }
    }

    private void beginPendingSeekFallback() {
        if (
            player == null
                || pendingSeekTarget < 0L
                || pendingSeekFallbackTried
                || pendingSeekId.isEmpty()
        ) {
            return;
        }
        MediaItem mediaItem = currentMediaItem;
        if (mediaItem == null) mediaItem = player.getCurrentMediaItem();
        if (mediaItem == null) {
            failPendingSeek("No active media item");
            return;
        }
        pendingSeekFallbackTried = true;
        currentMediaItem = mediaItem;
        Log.w(
            TAG,
            "reloading media at seek target id=" + pendingSeekId
                + " target=" + pendingSeekTarget
        );
        player.setMediaItem(mediaItem, pendingSeekTarget);
        player.prepare();
        player.setPlayWhenReady(pendingSeekResume);
        scheduleSeekVerification(pendingSeekId, 1100L);
    }

    private void completePendingSeek(long actualPosition) {
        String seekId = pendingSeekId;
        clearPendingSeek();
        currentPosition = Math.max(0L, actualPosition);
        broadcastState(seekId, currentPosition);
    }

    private void failPendingSeek(String reason) {
        String seekId = pendingSeekId;
        long target = pendingSeekTarget;
        clearPendingSeek();
        Log.w(TAG, "seek failed id=" + seekId + " target=" + target + ": " + reason);
        if (player != null) {
            currentPlaying = player.isPlaying();
            currentPosition = Math.max(0L, player.getCurrentPosition());
            currentDuration = Math.max(0L, player.getDuration());
        }
        Intent state = getStateIntent(this)
            .putExtra("seekFailed", true)
            .putExtra("seekId", seekId);
        sendBroadcast(state);
    }

    private void clearPendingSeek() {
        if (pendingSeekVerification != null) handler.removeCallbacks(pendingSeekVerification);
        pendingSeekVerification = null;
        pendingSeekId = "";
        pendingSeekTarget = -1L;
        pendingSeekRequestedAt = 0L;
        pendingSeekResume = false;
        pendingSeekFallbackTried = false;
    }

    private MediaItem createMediaItem(Uri uri, String title, String artist, String lyric) {
        MediaMetadata metadata = new MediaMetadata.Builder()
            .setTitle(title)
            .setDisplayTitle(title)
            .setArtist(artist)
            .setSubtitle(notificationLyrics ? lyric : "")
            .build();
        return new MediaItem.Builder()
            .setMediaId(currentTrackUid)
            .setUri(uri)
            .setMediaMetadata(metadata)
            .build();
    }

    private Map<String, String> parseRequestHeaders(String raw) {
        Map<String, String> headers = new LinkedHashMap<>();
        if (raw == null || raw.isEmpty()) return headers;
        try {
            JSONObject json = new JSONObject(raw);
            Iterator<String> names = json.keys();
            while (names.hasNext()) {
                String name = names.next();
                String value = json.optString(name, "");
                if (name != null && !name.isEmpty() && !value.isEmpty()) headers.put(name, value);
            }
        } catch (Exception ignored) {
        }
        return headers;
    }

    private void updateCurrentMetadata(Intent intent) {
        if (intent.hasExtra("title")) currentTitle = intent.getStringExtra("title");
        if (intent.hasExtra("artist")) currentArtist = intent.getStringExtra("artist");
        if (intent.hasExtra("lyric")) lyricText = intent.getStringExtra("lyric");
        if (intent.hasExtra("nextLyric")) nextLyricText = intent.getStringExtra("nextLyric");
        if (intent.hasExtra("lyricTimeline")) {
            String nextTimeline = intent.getStringExtra("lyricTimeline");
            if (nextTimeline == null) nextTimeline = "";
            if (!nextTimeline.equals(lyricTimelineJson)
                && (!nextTimeline.isEmpty() || lyricTimelineJson.isEmpty())) {
                lyricTimelineJson = nextTimeline;
                overlayLyricLines = parseOverlayLyricTimeline(nextTimeline);
                overlayRenderedLineIndex = -1;
                overlayRenderedProgressBucket = -1;
            }
        }
        if (intent.hasExtra("playbackMode")) {
            String requestedMode = intent.getStringExtra("playbackMode");
            if ("list".equals(requestedMode) || "single".equals(requestedMode) || "shuffle".equals(requestedMode)) {
                playbackMode = requestedMode;
                applyPlaybackMode();
            }
        }
        currentNextLyric = nextLyricText == null ? "" : nextLyricText;
        currentPlaybackMode = playbackMode;
        currentLyric = notificationLyrics ? lyricText : "";
        updateOverlay();
        broadcastState();
    }

    private List<OverlayLyricLine> parseOverlayLyricTimeline(String raw) {
        List<OverlayLyricLine> lines = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return lines;
        try {
            JSONArray rows = new JSONArray(raw);
            for (int index = 0; index < rows.length(); index++) {
                JSONArray row = rows.optJSONArray(index);
                if (row == null) continue;
                long lineStart = Math.max(0L, row.optLong(0, 0L));
                long lineEnd = Math.max(lineStart, row.optLong(1, lineStart));
                String text = row.optString(2, "");
                if (text.isEmpty()) continue;

                List<OverlayLyricChar> chars = new ArrayList<>();
                JSONArray charRows = row.optJSONArray(3);
                if (charRows != null) {
                    for (int charIndex = 0; charIndex < charRows.length(); charIndex++) {
                        JSONArray charRow = charRows.optJSONArray(charIndex);
                        if (charRow == null) continue;
                        String charText = charRow.optString(0, "");
                        if (charText.isEmpty()) continue;
                        long charStart = charRow.optLong(1, lineStart);
                        long charEnd = charRow.optLong(2, charStart);
                        chars.add(new OverlayLyricChar(charText, charStart, charEnd));
                    }
                }
                if (chars.isEmpty()) chars = fallbackOverlayChars(text, lineStart, lineEnd);
                lines.add(new OverlayLyricLine(lineStart, lineEnd, text, chars));
            }
            Collections.sort(lines, (left, right) -> Long.compare(left.timeMs, right.timeMs));
        } catch (Exception ignored) {
            lines.clear();
        }
        return lines;
    }

    private List<OverlayLyricChar> fallbackOverlayChars(String text, long startMs, long endMs) {
        List<String> symbols = new ArrayList<>();
        for (int offset = 0; offset < text.length(); ) {
            int codePoint = text.codePointAt(offset);
            symbols.add(new String(Character.toChars(codePoint)));
            offset += Character.charCount(codePoint);
        }
        if (symbols.isEmpty()) return Collections.emptyList();
        long safeEnd = Math.max(startMs + 80L, endMs);
        long span = Math.max(1L, (safeEnd - startMs) / symbols.size());
        List<OverlayLyricChar> chars = new ArrayList<>(symbols.size());
        for (int index = 0; index < symbols.size(); index++) {
            long charStart = startMs + span * index;
            long charEnd = index == symbols.size() - 1 ? safeEnd : startMs + span * (index + 1);
            chars.add(new OverlayLyricChar(symbols.get(index), charStart, charEnd));
        }
        return chars;
    }

    private void readSettings() {
        android.content.SharedPreferences preferences = getSharedPreferences("musicsquare-playback", Activity.MODE_PRIVATE);
        keepAlive = preferences.getBoolean("keepAlive", true);
        notificationLyrics = false;
        preferences.edit().putBoolean("notificationLyrics", false).apply();
        floatingLyrics = preferences.getBoolean("floatingLyrics", false);
        overlayLyricUnplayedColor = normalizeOverlayLyricUnplayedColor(preferences.getInt(
            "lyricUnplayedColor",
            preferences.getInt(
                "lyricColor1",
                preferences.getInt("floatingLyricsStartColor", Color.rgb(157, 152, 160))
            )
        ));
        overlayLyricPlayedColor = normalizeOverlayLyricPlayedColor(preferences.getInt(
            "lyricPlayedColor",
            preferences.getInt(
                "lyricColor3",
                preferences.getInt("floatingLyricsEndColor", Color.rgb(23, 21, 26))
            )
        ));
        appVisible = preferences.getBoolean("appVisible", true);
        overlayFontSp = Math.max(12, Math.min(26, preferences.getInt("overlayFontSize", 17)));
        overlayCollapsed = preferences.getBoolean("overlayCollapsed", false);
        playbackMode = preferences.getString("playbackMode", "list");
        if (!"list".equals(playbackMode) && !"single".equals(playbackMode) && !"shuffle".equals(playbackMode)) {
            playbackMode = "list";
        }
        currentPlaybackMode = playbackMode;
    }

    private static boolean isWhiteLikeOverlayLyricColor(int color) {
        return Color.red(color) >= 240 && Color.green(color) >= 240 && Color.blue(color) >= 240;
    }

    private static int normalizeOverlayLyricUnplayedColor(int color) {
        return isWhiteLikeOverlayLyricColor(color) ? Color.rgb(157, 152, 160) : color;
    }

    private static int normalizeOverlayLyricPlayedColor(int color) {
        return isWhiteLikeOverlayLyricColor(color) ? Color.rgb(23, 21, 26) : color;
    }

    private void updateNotificationPolicy() {
        setShowNotificationForIdlePlayer(
            keepAlive
                ? MediaSessionService.SHOW_NOTIFICATION_FOR_IDLE_PLAYER_ALWAYS
                : MediaSessionService.SHOW_NOTIFICATION_FOR_IDLE_PLAYER_NEVER
        );
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) return true;
        if (focusListener == null) {
            focusListener = change -> {
                if (player == null) return;
                if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                    volumeBeforeDuck = player.getVolume();
                    player.setVolume(Math.min(volumeBeforeDuck, 0.25f));
                } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
                    player.setVolume(volumeBeforeDuck);
                    if (resumeAfterTransientFocusLoss) {
                        resumeAfterTransientFocusLoss = false;
                        player.play();
                    }
                } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    resumeAfterTransientFocusLoss = player.isPlaying();
                    player.pause();
                } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
                    resumeAfterTransientFocusLoss = false;
                    player.pause();
                }
                broadcastState();
            };
        }
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest == null) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attributes)
                    .setWillPauseWhenDucked(false)
                    .setOnAudioFocusChangeListener(focusListener, handler)
                    .build();
            }
            result = audioManager.requestAudioFocus(focusRequest);
        } else {
            result = audioManager.requestAudioFocus(
                focusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
        }
        return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonAudioFocus() {
        if (audioManager == null || focusListener == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        } else {
            audioManager.abandonAudioFocus(focusListener);
        }
    }

    private void broadcastState() {
        broadcastState(null);
    }

    private void broadcastState(String seekId) {
        broadcastState(seekId, null);
    }

    private void broadcastState(String seekId, Long positionOverride) {
        if (player != null) {
            currentPlaying = player.isPlaying();
            currentPosition = Math.max(0, player.getCurrentPosition());
            currentDuration = Math.max(0, player.getDuration());
        }
        if (positionOverride != null) currentPosition = Math.max(0L, positionOverride);
        Intent state = getStateIntent(this);
        if (seekId != null && !seekId.isEmpty()) {
            state.putExtra("seekAcknowledged", true);
            state.putExtra("seekId", seekId);
        }
        sendBroadcast(state);
    }

    private void updateOverlay() {
        if (!running) return;
        boolean shouldShow = floatingLyrics && !appVisible && isScreenInteractive()
            && Settings.canDrawOverlays(this);
        if (!shouldShow) {
            removeOverlay();
            return;
        }
        ensureOverlayView();
        updateOverlayContent();
        syncOverlayTicker();
        if (overlayView.getParent() == null) {
            overlayParams = new WindowManager.LayoutParams(
                overlayCollapsed ? WindowManager.LayoutParams.WRAP_CONTENT : overlayWindowWidth(),
                WindowManager.LayoutParams.WRAP_CONTENT,
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                android.graphics.PixelFormat.TRANSLUCENT
            );
            overlayParams.gravity = Gravity.TOP | Gravity.START;
            overlayParams.x = Math.max(0, (getResources().getDisplayMetrics().widthPixels - overlayWindowWidth()) / 2);
            overlayParams.y = dp(62);
            try {
                applyOverlayCollapsedState();
                windowManager.addView(overlayView, overlayParams);
                overlayView.post(this::clampOverlayToScreen);
            } catch (WindowManager.BadTokenException | SecurityException error) {
                removeOverlay();
                overlayView = null;
            }
        } else {
            applyOverlayCollapsedState();
        }
    }

    private void ensureOverlayView() {
        if (overlayView != null) return;
        overlayControlsVisible = false;
        overlayView = new FrameLayout(this);
        overlayView.setPadding(dp(4), dp(4), dp(4), dp(4));
        overlayView.setClipChildren(false);
        overlayView.setClipToPadding(false);

        overlayExpandedPanel = new LinearLayout(this);
        overlayExpandedPanel.setOrientation(LinearLayout.VERTICAL);
        overlayExpandedPanel.setGravity(Gravity.CENTER);
        overlayExpandedPanel.setPadding(dp(8), dp(5), dp(8), dp(5));
        overlayExpandedPanel.setBackground(null);
        overlayExpandedPanel.setElevation(0f);
        overlayView.addView(
            overlayExpandedPanel,
            new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        );

        overlayLyricsBlock = new LinearLayout(this);
        overlayLyricsBlock.setOrientation(LinearLayout.VERTICAL);
        overlayLyricsBlock.setGravity(Gravity.CENTER);
        overlayCurrentView = createOverlayLyricView(true);
        overlayNextView = createOverlayLyricView(false);
        overlayLyricsBlock.addView(overlayCurrentView, lyricLayoutParams(0));
        overlayLyricsBlock.addView(overlayNextView, lyricLayoutParams(dp(2)));
        overlayExpandedPanel.addView(
            overlayLyricsBlock,
            new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        );
        attachOverlayLyricGestures(overlayLyricsBlock);
        attachOverlayLyricGestures(overlayCurrentView);
        attachOverlayLyricGestures(overlayNextView);

        overlayControlsRow = new LinearLayout(this);
        overlayControlsRow.setOrientation(LinearLayout.HORIZONTAL);
        overlayControlsRow.setGravity(Gravity.CENTER_VERTICAL);
        overlayControlsRow.setVisibility(View.GONE);
        overlayExpandedPanel.addView(
            overlayControlsRow,
            new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        );

        ImageButton fontDown = createOverlayIconButton(
            R.drawable.ic_overlay_text_decrease,
            "减小悬浮歌词字号"
        );
        ImageButton fontUp = createOverlayIconButton(
            R.drawable.ic_overlay_text_increase,
            "增大悬浮歌词字号"
        );
        ImageButton previous = createOverlayIconButton(R.drawable.ic_overlay_previous, "上一首");
        overlayPlayButton = createOverlayIconButton(R.drawable.ic_overlay_pause, "暂停播放");
        ImageButton next = createOverlayIconButton(R.drawable.ic_overlay_next, "下一首");
        overlayModeButton = createOverlayIconButton(R.drawable.ic_overlay_mode_list, "更改播放方式");
        ImageButton collapse = createOverlayIconButton(R.drawable.ic_overlay_collapse, "折叠悬浮歌词");

        addOverlayControl(overlayControlsRow, fontDown);
        addOverlayControl(overlayControlsRow, fontUp);
        addOverlayControl(overlayControlsRow, previous);
        addOverlayControl(overlayControlsRow, overlayPlayButton);
        addOverlayControl(overlayControlsRow, next);
        addOverlayControl(overlayControlsRow, overlayModeButton);
        addOverlayControl(overlayControlsRow, collapse);

        fontDown.setOnClickListener(view -> changeOverlayFontSize(-1));
        fontUp.setOnClickListener(view -> changeOverlayFontSize(1));
        previous.setOnClickListener(view -> {
            if (!seekNativeQueue(-1)) sendFloatingCommand("previous", "");
        });
        next.setOnClickListener(view -> {
            if (!seekNativeQueue(1)) sendFloatingCommand("next", "");
        });
        overlayPlayButton.setOnClickListener(view -> toggleOverlayPlayback());
        overlayModeButton.setOnClickListener(view -> cyclePlaybackMode());
        collapse.setOnClickListener(view -> setOverlayCollapsed(true));

        overlayCollapsedButton = createOverlayIconButton(R.drawable.ic_overlay_lyrics, "展开悬浮歌词");
        overlayCollapsedButton.setOnClickListener(view -> setOverlayCollapsed(false));
        overlayCollapsedButton.setOnTouchListener(new OverlayDragTouchListener());
        FrameLayout.LayoutParams collapsedParams = new FrameLayout.LayoutParams(dp(50), dp(50));
        collapsedParams.gravity = Gravity.START | Gravity.TOP;
        overlayView.addView(overlayCollapsedButton, collapsedParams);
    }

    private void attachOverlayLyricGestures(View view) {
        view.setClickable(true);
        view.setFocusable(true);
        view.setOnClickListener(ignored -> toggleOverlayControls());
        view.setOnTouchListener(new OverlayDragTouchListener());
    }

    private final class OverlayDragTouchListener implements View.OnTouchListener {
        private final int touchSlop = ViewConfiguration.get(MusicPlaybackService.this).getScaledTouchSlop();
        private float downRawX;
        private float downRawY;
        private int downWindowX;
        private int downWindowY;
        private boolean dragging;

        @Override
        public boolean onTouch(View view, MotionEvent event) {
            if (overlayView == null || overlayParams == null) return false;
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downRawX = event.getRawX();
                    downRawY = event.getRawY();
                    downWindowX = overlayParams.x;
                    downWindowY = overlayParams.y;
                    dragging = false;
                    view.setPressed(true);
                    return true;
                case MotionEvent.ACTION_MOVE:
                    float deltaX = event.getRawX() - downRawX;
                    float deltaY = event.getRawY() - downRawY;
                    if (!dragging && Math.hypot(deltaX, deltaY) >= touchSlop) {
                        dragging = true;
                        view.setPressed(false);
                    }
                    if (dragging) {
                        overlayParams.x = downWindowX + Math.round(deltaX);
                        overlayParams.y = downWindowY + Math.round(deltaY);
                        clampOverlayToScreen();
                        try {
                            windowManager.updateViewLayout(overlayView, overlayParams);
                        } catch (IllegalArgumentException ignored) {
                        }
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    view.setPressed(false);
                    if (!dragging) view.performClick();
                    dragging = false;
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    view.setPressed(false);
                    dragging = false;
                    return true;
                default:
                    return false;
            }
        }
    }

    private void clampOverlayToScreen() {
        if (overlayView == null || overlayParams == null) return;
        int screenWidth = getResources().getDisplayMetrics().widthPixels;
        int screenHeight = getResources().getDisplayMetrics().heightPixels;
        int viewWidth = overlayView.getWidth();
        int viewHeight = overlayView.getHeight();
        if (viewWidth <= 0) {
            viewWidth = overlayParams.width > 0 ? overlayParams.width : dp(overlayCollapsed ? 50 : 320);
        }
        if (viewHeight <= 0) {
            viewHeight = dp(overlayCollapsed ? 50 : 110);
        }
        overlayParams.x = Math.max(0, Math.min(overlayParams.x, Math.max(0, screenWidth - viewWidth)));
        overlayParams.y = Math.max(0, Math.min(overlayParams.y, Math.max(0, screenHeight - viewHeight)));
    }

    private void toggleOverlayControls() {
        overlayControlsVisible = !overlayControlsVisible;
        syncOverlayControlsVisibility();
    }

    private void syncOverlayControlsVisibility() {
        if (overlayControlsRow == null) return;
        overlayControlsRow.setVisibility(overlayControlsVisible ? View.VISIBLE : View.GONE);
    }

    private TextView createOverlayLyricView(boolean current) {
        TextView view = new TextView(this);
        view.setTextColor(current ? overlayLyricUnplayedColor : OVERLAY_NEXT_COLOR);
        view.setTextSize(current ? overlayFontSp : Math.max(12, overlayFontSp - 3));
        view.setTypeface(Typeface.DEFAULT, current ? Typeface.BOLD : Typeface.NORMAL);
        view.setGravity(Gravity.CENTER);
        view.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        view.setSingleLine(false);
        view.setMaxLines(current ? OVERLAY_CURRENT_MAX_LINES : OVERLAY_NEXT_MAX_LINES);
        view.setEllipsize(null);
        view.setHorizontallyScrolling(false);
        view.setLineSpacing(0f, 1.08f);
        view.setIncludeFontPadding(false);
        view.setPadding(0, dp(1), 0, dp(1));
        view.setVerticalScrollBarEnabled(false);
        view.setShadowLayer(dp(1), 0, dp(.5f), 0x40000000);
        return view;
    }

    private LinearLayout.LayoutParams lyricLayoutParams(int topMargin) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.topMargin = topMargin;
        return params;
    }

    private ImageButton createOverlayIconButton(int drawableResource, String description) {
        ImageButton button = new ImageButton(this);
        button.setImageResource(drawableResource);
        button.setColorFilter(Color.WHITE);
        button.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        button.setBackground(null);
        button.setElevation(0f);
        button.setPadding(dp(8), dp(8), dp(8), dp(8));
        button.setMinimumWidth(0);
        button.setMinimumHeight(0);
        button.setContentDescription(description);
        button.setClickable(true);
        button.setFocusable(true);
        return button;
    }

    private void addOverlayControl(LinearLayout controls, ImageButton button) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(40), 1f);
        params.setMargins(dp(1), dp(4), dp(1), 0);
        controls.addView(button, params);
    }

    private long overlayFramePositionMs(long frameTimeNanos) {
        if (player == null) return 0L;
        long actualPositionMs = Math.max(0L, player.getCurrentPosition());
        if (overlayFrameAnchorNanos <= 0L || overlayLastFrameActualPositionMs < 0L) {
            overlayFrameAnchorNanos = frameTimeNanos;
            overlayFrameAnchorPositionMs = actualPositionMs;
        } else {
            long elapsedMs = Math.max(0L, (frameTimeNanos - overlayFrameAnchorNanos) / 1_000_000L);
            long predictedPositionMs = overlayFrameAnchorPositionMs + elapsedMs;
            boolean seeked = Math.abs(actualPositionMs - overlayLastFrameActualPositionMs) > 500L;
            boolean drifted = Math.abs(predictedPositionMs - actualPositionMs)
                > OVERLAY_POSITION_RESYNC_MS;
            if (seeked || drifted) {
                overlayFrameAnchorNanos = frameTimeNanos;
                overlayFrameAnchorPositionMs = actualPositionMs;
            }
        }
        overlayLastFrameActualPositionMs = actualPositionMs;
        long positionMs = overlayFrameAnchorPositionMs +
            Math.max(0L, (frameTimeNanos - overlayFrameAnchorNanos) / 1_000_000L);
        long durationMs = player.getDuration();
        return durationMs > 0L ? Math.min(positionMs, durationMs) : positionMs;
    }

    private void resetOverlayFrameClock() {
        overlayFrameAnchorNanos = 0L;
        overlayFrameAnchorPositionMs = 0L;
        overlayLastFrameActualPositionMs = -1L;
    }

    private void updateOverlayContent() {
        long positionMs = player == null ? 0L : Math.max(0L, player.getCurrentPosition());
        updateOverlayContent(positionMs);
    }

    private void updateOverlayContent(long positionMs) {
        if (overlayCurrentView == null || overlayNextView == null) return;
        if (overlayLyricLines.isEmpty()) {
            String currentText = lyricText == null || lyricText.trim().isEmpty()
                ? "未获取到歌词"
                : lyricText;
            String nextText = nextLyricText == null || nextLyricText.isEmpty() ? " " : nextLyricText;
            boolean textChanged = overlayRenderedLineIndex != -2
                || !currentText.equals(overlayRenderedCurrentText)
                || !nextText.equals(overlayRenderedNextText);
            if (textChanged) {
                overlayCurrentView.setText(currentText);
                overlayNextView.setText(nextText);
                overlayRenderedCurrentText = currentText;
                overlayRenderedNextText = nextText;
            }
            overlayCurrentCharSpans = Collections.emptyList();
            overlayRenderedLineIndex = -2;
            overlayRenderedProgressBucket = -1;
        } else {
            int currentIndex = findOverlayLyricIndex(positionMs);
            OverlayLyricLine currentLine = overlayLyricLines.get(currentIndex);
            int nextIndex = currentIndex + 1;
            OverlayLyricLine nextLine = nextIndex < overlayLyricLines.size()
                ? overlayLyricLines.get(nextIndex)
                : null;
            float progressBucket = overlayProgressBucket(currentLine, positionMs);
            boolean lineChanged = overlayRenderedLineIndex != currentIndex;
            if (lineChanged) {
                SpannableStringBuilder currentText = buildOverlayCurrentText(currentLine, positionMs);
                List<OverlayLyricProgressSpan> charSpans = new ArrayList<>();
                Collections.addAll(
                    charSpans,
                    currentText.getSpans(0, currentText.length(), OverlayLyricProgressSpan.class)
                );
                String renderedNextText = nextLine == null ? " " : nextLine.text;
                overlayCurrentCharSpans = charSpans;
                overlayCurrentView.setText(currentText);
                overlayNextView.setText(renderedNextText);
                overlayRenderedCurrentText = currentLine.text;
                overlayRenderedNextText = renderedNextText;
                overlayRenderedLineIndex = currentIndex;
                overlayRenderedProgressBucket = progressBucket;
            } else if (
                !overlayCurrentCharSpans.isEmpty()
                    && overlayCurrentCharSpans.size() == currentLine.chars.size()
                    && Math.abs(overlayRenderedProgressBucket - progressBucket) >= OVERLAY_PROGRESS_EPSILON
            ) {
                boolean changed = false;
                for (int index = 0; index < overlayCurrentCharSpans.size(); index++) {
                    changed |= overlayCurrentCharSpans.get(index).setProgress(
                        overlayCharFillProgress(currentLine.chars, index, positionMs)
                    );
                }
                overlayRenderedProgressBucket = progressBucket;
                if (changed) overlayCurrentView.invalidate();
            }
        }
        if (
            overlayPlayButton != null
                && (overlayRenderedPlaying == null || overlayRenderedPlaying != currentPlaying)
        ) {
            overlayRenderedPlaying = currentPlaying;
            overlayPlayButton.setImageResource(
                currentPlaying ? R.drawable.ic_overlay_pause : R.drawable.ic_overlay_play
            );
            overlayPlayButton.setContentDescription(currentPlaying ? "暂停播放" : "继续播放");
        }
        if (overlayModeButton != null && !playbackMode.equals(overlayRenderedMode)) {
            overlayRenderedMode = playbackMode;
            String label = playbackModeLabel();
            overlayModeButton.setImageResource(playbackModeIcon());
            overlayModeButton.setContentDescription("更改播放方式，当前" + label);
        }
    }

    private int findOverlayLyricIndex(long positionMs) {
        int low = 0;
        int high = overlayLyricLines.size() - 1;
        int result = 0;
        while (low <= high) {
            int middle = (low + high) >>> 1;
            if (overlayLyricLines.get(middle).timeMs <= positionMs) {
                result = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }
        return result;
    }

    private float overlayProgressBucket(OverlayLyricLine line, long positionMs) {
        long durationMs = Math.max(1L, line.endMs - line.timeMs);
        long elapsedMs = Math.max(0L, Math.min(durationMs, positionMs - line.timeMs));
        return (float) elapsedMs / durationMs;
    }

    private SpannableStringBuilder buildOverlayCurrentText(OverlayLyricLine line, long positionMs) {
        SpannableStringBuilder builder = new SpannableStringBuilder();
        List<OverlayLyricChar> chars = line.chars;
        if (chars.isEmpty()) {
            builder.append(line.text);
            return builder;
        }
        for (int index = 0; index < chars.size(); index++) {
            OverlayLyricChar item = chars.get(index);
            int start = builder.length();
            builder.append(item.text);
            int end = builder.length();
            if (end <= start) continue;
            builder.setSpan(
                new OverlayLyricProgressSpan(
                    item.text,
                    overlayCharFillProgress(chars, index, positionMs),
                    overlayLyricUnplayedColor,
                    overlayLyricPlayedColor
                ),
                start,
                end,
                Spannable.SPAN_EXCLUSIVE_EXCLUSIVE
            );
        }
        return builder;
    }

    private float overlayCharFillProgress(
        List<OverlayLyricChar> chars,
        int index,
        long positionMs
    ) {
        OverlayLyricChar item = chars.get(index);
        if (positionMs >= item.endMs) return 1f;
        if (positionMs <= item.startMs) return 0f;
        if (index + 1 < chars.size() && positionMs >= chars.get(index + 1).startMs) return 1f;
        long durationMs = Math.max(1L, item.endMs - item.startMs);
        return Math.max(0f, Math.min(1f, (float) (positionMs - item.startMs) / durationMs));
    }

    private void syncOverlayTicker() {
        if (choreographer != null) choreographer.removeFrameCallback(overlayFrameCallback);
        if (!running || !isScreenInteractive() || overlayView == null || player == null
            || !player.isPlaying() || overlayCollapsed || overlayLyricLines.isEmpty()) {
            resetOverlayFrameClock();
            return;
        }
        choreographer.postFrameCallback(overlayFrameCallback);
    }

    private int playbackModeIcon() {
        if ("single".equals(playbackMode)) return R.drawable.ic_overlay_mode_single;
        if ("shuffle".equals(playbackMode)) return R.drawable.ic_overlay_mode_shuffle;
        return R.drawable.ic_overlay_mode_list;
    }

    private String playbackModeLabel() {
        if ("single".equals(playbackMode)) return "单曲";
        if ("shuffle".equals(playbackMode)) return "随机";
        return "列表";
    }

    private void changeOverlayFontSize(int delta) {
        overlayFontSp = Math.max(12, Math.min(26, overlayFontSp + delta));
        if (overlayCurrentView != null) overlayCurrentView.setTextSize(overlayFontSp);
        if (overlayNextView != null) overlayNextView.setTextSize(Math.max(12, overlayFontSp - 3));
        getSharedPreferences("musicsquare-playback", Activity.MODE_PRIVATE)
            .edit()
            .putInt("overlayFontSize", overlayFontSp)
            .apply();
        overlayRenderedProgressBucket = -1;
        updateOverlayContent();
    }

    private void toggleOverlayPlayback() {
        if (player == null) return;
        if (player.isPlaying()) {
            player.pause();
            abandonAudioFocus();
        } else if (requestAudioFocus()) {
            player.play();
        }
        updateOverlay();
        broadcastState();
    }

    private void cyclePlaybackMode() {
        if ("list".equals(playbackMode)) playbackMode = "single";
        else if ("single".equals(playbackMode)) playbackMode = "shuffle";
        else playbackMode = "list";
        currentPlaybackMode = playbackMode;
        applyPlaybackMode();
        getSharedPreferences("musicsquare-playback", Activity.MODE_PRIVATE)
            .edit()
            .putString("playbackMode", playbackMode)
            .apply();
        updateOverlayContent();
        sendFloatingCommand("playmode", playbackMode);
    }

    private void sendFloatingCommand(String command, String value) {
        Intent intent = new Intent(ACTION_FLOATING_COMMAND)
            .setPackage(getPackageName())
            .putExtra("command", command);
        if (value != null) intent.putExtra("mode", value);
        sendBroadcast(intent);
    }

    private void setOverlayCollapsed(boolean collapsed) {
        overlayCollapsed = collapsed;
        if (collapsed) overlayControlsVisible = false;
        getSharedPreferences("musicsquare-playback", Activity.MODE_PRIVATE)
            .edit()
            .putBoolean("overlayCollapsed", collapsed)
            .apply();
        applyOverlayCollapsedState();
        if (!collapsed) {
            overlayRenderedProgressBucket = -1;
            updateOverlayContent();
        }
        syncOverlayTicker();
    }

    private void applyOverlayCollapsedState() {
        if (overlayExpandedPanel == null || overlayCollapsedButton == null) return;
        overlayExpandedPanel.setVisibility(overlayCollapsed ? View.GONE : View.VISIBLE);
        overlayCollapsedButton.setVisibility(overlayCollapsed ? View.VISIBLE : View.GONE);
        syncOverlayControlsVisibility();
        if (overlayParams == null || overlayView == null) return;
        overlayParams.width = overlayCollapsed
            ? WindowManager.LayoutParams.WRAP_CONTENT
            : overlayWindowWidth();
        if (overlayView.getParent() != null) {
            try {
                windowManager.updateViewLayout(overlayView, overlayParams);
                overlayView.post(this::clampOverlayToScreen);
            } catch (IllegalArgumentException ignored) {
            }
        }
    }

    private int overlayWindowWidth() {
        int screenWidth = getResources().getDisplayMetrics().widthPixels;
        return Math.min(screenWidth - dp(24), dp(370));
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void removeOverlay() {
        if (choreographer != null) choreographer.removeFrameCallback(overlayFrameCallback);
        resetOverlayFrameClock();
        if (overlayView != null && overlayView.getParent() != null) {
            try {
                windowManager.removeView(overlayView);
            } catch (IllegalArgumentException ignored) {
            }
        }
        overlayView = null;
        overlayParams = null;
        overlayExpandedPanel = null;
        overlayLyricsBlock = null;
        overlayControlsRow = null;
        overlayCollapsedButton = null;
        overlayCurrentView = null;
        overlayNextView = null;
        overlayPlayButton = null;
        overlayModeButton = null;
        overlayControlsVisible = false;
        overlayRenderedLineIndex = -1;
        overlayRenderedProgressBucket = -1;
        overlayCurrentCharSpans = Collections.emptyList();
        overlayRenderedCurrentText = "";
        overlayRenderedNextText = "";
        overlayRenderedPlaying = null;
        overlayRenderedMode = "";
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (keepAlive && player != null && player.getMediaItemCount() > 0) return;
        if (!keepAlive && player != null) {
            clearPendingSeek();
            stopProgressTasks();
            player.pause();
            player.clearMediaItems();
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        if (activeInstance == this) activeInstance = null;
        clearPendingSeek();
        stopProgressTasks();
        handler.removeCallbacksAndMessages(null);
        unregisterReceiver(screenReceiver);
        removeOverlay();
        abandonAudioFocus();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) player.release();
        handler.removeCallbacksAndMessages(null);
        currentPlaying = false;
        currentEnded = false;
        currentPosition = 0L;
        currentDuration = 0L;
        currentTitle = "";
        currentArtist = "";
        currentTrackUid = "";
        currentQueueIndex = -1;
        currentQueueSize = 0;
        nativeQueueTracks.clear();
        nativeQueueSize = 0;
        currentLyric = "";
        currentNextLyric = "";
        player = null;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return super.onBind(intent);
    }
}

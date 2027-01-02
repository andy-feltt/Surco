package app.surco;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** The playback clock, including seeks and pauses, drives the highlighted line. */
final class LyricsView extends LinearLayout {
    private final MainActivity host;
    private final Ui ui;
    private final LyricsClient client;
    private final boolean compact;
    private final ScrollView options;
    private final LinearLayout header, footer;
    private final ImageView tools;
    private final TextView source, change, status, privacy, search, pick;
    private final TextView earlier, delay, later, follow;
    private final ListView lyrics;
    private final View before, after;
    private final Verses adapter = new Verses();
    private final Runnable resume = this::follow;
    private final Runnable tick = this::sample;
    private final Runnable recenter = () -> center(false);
    private String id = "", origin = "";
    private JSONArray lines = new JSONArray();
    private int active = -1, offset, savedOffset;
    private long position, holdUntil;
    private boolean synced, browsing, dragging, adjusting;

    private int dp(float v) { return ui.dp(v); }
    private LayoutParams space() { return new LayoutParams(0, -1, 1); }

    LyricsView(MainActivity host) {
        super(host);
        this.host = host;
        ui = host.ui;
        client = Engine.get(host).lyrics;
        compact = getResources().getConfiguration().screenHeightDp < 720;
        setOrientation(VERTICAL);

        options = new ScrollView(host);
        header = ui.row();
        header.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        source = ui.label("", 11);
        source.setTextColor(ui.muted);
        ui.single(source);
        header.addView(source, space());
        follow = control("Seguir", 11, this::follow);
        follow.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        header.addView(follow, space());
        change = control("Cambiar", 11, () -> {
            if (options.getVisibility() == VISIBLE) showLines();
            else choices("Cambiar la letra", false);
        });
        header.addView(change, -2, -1);
        tools = ui.imageButton("more", "Opciones de letra", 44, 21, false, this::toggleTools);
        tools.setBackground(ui.glass(24));
        header.addView(tools);
        int bar = dp(44);
        addView(header, -1, bar);

        options.setFillViewport(true);
        options.setVerticalScrollBarEnabled(false);
        LinearLayout content = ui.column();
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(3), dp(9), dp(3), dp(9));
        status = ui.title("", compact ? 26 : 31);
        status.setGravity(Gravity.CENTER);
        status.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        content.addView(status, -1, -2);
        privacy = ui.label("Al buscar en LRCLIB, Surco enviará el título y el artista.", 11);
        privacy.setTextColor(ui.muted);
        privacy.setGravity(Gravity.CENTER);
        privacy.setPadding(0, dp(5), 0, dp(4));
        content.addView(privacy, -1, -2);
        search = ui.button("Buscar en LRCLIB", true, () -> {
            adjusting = false;
            choices("Buscando en LRCLIB…", true);
            client.search(id);
        });
        pick = ui.button("Abrir archivo .lrc o .txt", false, () -> host.pickLyrics(id));
        for (TextView button : new TextView[]{search, pick}) {
            button.setMinHeight(dp(compact ? 36 : 43));
            button.setTextSize(12);
            LayoutParams layout = new LayoutParams(-1, -2);
            layout.topMargin = dp(8);
            content.addView(button, layout);
        }
        options.addView(content, -1, -2);
        addView(options, new LayoutParams(-1, 0, 1));

        // Recycle rows even on large files. Extra space at each end lets the
        // first and last lines sit in the middle just like the others.
        lyrics = new ListView(host);
        lyrics.setDivider(null);
        lyrics.setSelector(new ColorDrawable(Color.TRANSPARENT));
        lyrics.setCacheColorHint(Color.TRANSPARENT);
        lyrics.setVerticalScrollBarEnabled(false);
        lyrics.setFadingEdgeLength(dp(23));
        before = new View(host);
        after = new View(host);
        lyrics.addHeaderView(before, null, false);
        lyrics.addFooterView(after, null, false);
        lyrics.setAdapter(adapter);
        lyrics.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob) -> {
            if (r - l != or - ol || b - t != ob - ot) resize();
        });
        lyrics.setOnItemClickListener((parent, view, index, rowId) -> {
            if (!synced || index < 1 || index > lines.length()) return;
            long seek = Math.max(0, cue(index - 1));
            // MediaPlayer.seekTo is asynchronous. Don't immediately follow an
            // old position sample while the decoder is moving to the target.
            holdUntil = SystemClock.uptimeMillis() + 260;
            select(seek);
            follow();
            host.send("seek", "position", seek);
        });
        lyrics.setOnScrollListener(new AbsListView.OnScrollListener() {
            public void onScroll(AbsListView v, int first, int count, int total) {}
            public void onScrollStateChanged(AbsListView v, int state) {
                if (state == SCROLL_STATE_TOUCH_SCROLL && synced) {
                    removeCallbacks(resume);
                    browse(true);
                } else if (state == SCROLL_STATE_IDLE && browsing) {
                    removeCallbacks(resume);
                    postDelayed(resume, 4500);
                }
            }
        });
        addView(lyrics, new LayoutParams(-1, 0, 1));

        footer = ui.row();
        footer.setBackground(ui.glass(28));footer.setPadding(dp(15),0,dp(4),0);
        TextView label = ui.label("Sincronía", 11);
        label.setTextColor(ui.muted);
        ui.single(label);
        footer.addView(label, space());
        earlier = control("−", 19, () -> adjust(offset - 500));
        earlier.setContentDescription("Mostrar la letra medio segundo antes");
        delay = control("", 12, () -> adjust(0));
        later = control("+", 19, () -> adjust(offset + 500));
        later.setContentDescription("Mostrar la letra medio segundo después");
        footer.addView(earlier, bar, -1);
        footer.addView(delay, dp(76), -1);
        footer.addView(later, bar, -1);
        addView(footer, -1, bar);
        choices("Leyendo letra…", true);
    }

    private void toggleTools() {
        setTools(!tools.isSelected());
    }

    private void setTools(boolean expanded) {
        tools.setSelected(expanded);
        tools.setImageBitmap(ui.asset(expanded ? "close" : "more"));
        String action = expanded ? "Ocultar opciones de letra" : "Opciones de letra";
        tools.setContentDescription(action);
        tools.setTooltipText(action);
        source.setVisibility(expanded && !browsing ? VISIBLE : GONE);
        change.setVisibility(expanded ? VISIBLE : GONE);
        footer.setVisibility(expanded && synced ? VISIBLE : GONE);
    }

    boolean closeTools() {
        if (options.getVisibility() == VISIBLE && header.getVisibility() == VISIBLE) {
            showLines();
            return true;
        }
        if (!tools.isSelected()) return false;
        setTools(false);
        return true;
    }

    // Keep a gesture that started on scrollable text with that list until release.
    boolean scrollsAt(float y) {
        View text = lyrics.getVisibility() == VISIBLE ? lyrics : options;
        return y >= text.getTop() && y < text.getBottom()
                && (text.canScrollVertically(-1) || text.canScrollVertically(1));
    }

    private TextView control(String text, int size, Runnable action) {
        TextView button = ui.label(text, size);
        button.setTypeface(ui.bold);
        button.setGravity(Gravity.CENTER);
        button.setPadding(dp(6), 0, dp(6), 0);
        button.setFocusable(true);
        button.setOnClickListener(v -> action.run());
        return button;
    }

    void clear() {
        id = "";
        lines = new JSONArray();
        active = -1;
        position = holdUntil = 0;
        synced = dragging = adjusting = false;
        adapter.notifyDataSetChanged();
        removeCallbacks(resume);
        removeCallbacks(recenter);
        browse(false);
        choices("Leyendo letra…", true);
    }

    void bind(String song) {
        if (id.equals(song)) return;
        clear();
        id = song;
        client.load(song);
    }

    void importing(String song) {
        if (id.equals(song)) {
            adjusting = false;
            choices("Abriendo archivo…", true);
        }
    }

    private void choices(String title, boolean busy) {
        removeCallbacks(tick);
        removeCallbacks(resume);
        browse(false);
        setTools(false);
        lyrics.setVisibility(GONE);
        tools.setVisibility(GONE);
        change.setText("Volver");
        change.setVisibility(VISIBLE);
        header.setVisibility(!busy && lines.length() > 0 ? VISIBLE : GONE);
        options.setVisibility(VISIBLE);
        options.scrollTo(0, 0);
        status.setText(title);
        boolean online = !busy && !id.matches("demo[123]");
        search.setVisibility(online ? VISIBLE : GONE);
        privacy.setVisibility(online ? VISIBLE : GONE);
        pick.setVisibility(busy ? GONE : VISIBLE);
    }

    void receive(JSONObject result) {
        if (id.isEmpty() || !id.equals(result.optString("id"))) return;
        String kind = result.optString("kind");
        JSONArray data = result.optJSONArray("lines");
        boolean wasAdjusting = adjusting;
        adjusting = false;
        if ("instrumental".equals(kind) || "empty".equals(kind)) {
            active = -1;
            synced = false;
            lines = new JSONArray();
            adapter.notifyDataSetChanged();
        }
        if (data == null || data.length() == 0 || "error".equals(kind)) {
            if ("error".equals(kind)) host.toast(result.optString("message", "No se pudo abrir la letra."));
            if (lines.length() > 0) {
                offset = savedOffset;
                showLines();
            } else if (result.optBoolean("restore")) {
                choices("Leyendo letra…", true);
                client.load(id);
            } else choices("instrumental".equals(kind) ? "Pista instrumental"
                    : "error".equals(kind) ? "No se pudo cargar la letra" : "Añade la letra", false);
            return;
        }
        savedOffset = offset = result.optInt("offset");
        if (wasAdjusting && lines.length() > 0) {
            controls();
            select(position);
            return;
        }
        active = -1;
        origin = result.optString("source");
        synced = "synced".equals(kind);
        lines = data;
        adapter.notifyDataSetChanged();
        showLines();
    }

    private void showLines() {
        options.setVisibility(GONE);
        header.setVisibility(VISIBLE);
        tools.setVisibility(VISIBLE);
        source.setText((synced ? "Sincronizada" : "Sin tiempos") + (origin.isEmpty() ? "" : " · " + origin));
        change.setText("Cambiar");
        lyrics.setVisibility(VISIBLE);
        lyrics.setVerticalFadingEdgeEnabled(synced);
        setTools(false);
        controls();
        resize();
        if (synced) {
            select(position);
            follow();
            sample();
        } else lyrics.setSelection(0);
    }

    private void resize() {
        int margin = synced ? lyrics.getHeight() / 2 : dp(8);
        before.setLayoutParams(new AbsListView.LayoutParams(-1, margin));
        after.setLayoutParams(new AbsListView.LayoutParams(-1, margin));
        removeCallbacks(recenter);
        if (synced) post(recenter);
    }

    private void controls() {
        String value = String.format(Locale.ROOT, "%.1f", offset / 1000.0).replace('.', ',');
        delay.setText((offset > 0 ? "+" : "") + value + " s");
        delay.setContentDescription(delay.getText() + ". Restablecer el ajuste de la letra");
        earlier.setEnabled(offset > -30000);
        later.setEnabled(offset < 30000);
        earlier.setAlpha(earlier.isEnabled() ? 1f : .4f);
        later.setAlpha(later.isEnabled() ? 1f : .4f);
    }

    private void adjust(int ms) {
        offset = Math.max(-30000, Math.min(ms, 30000));
        adjusting = true;
        controls();
        select(position);
        follow();
        client.adjust(id, offset);
    }

    private void browse(boolean on) {
        browsing = on;
        source.setVisibility(tools.isSelected() && !on ? VISIBLE : GONE);
        follow.setVisibility(on ? VISIBLE : GONE);
    }

    void follow() {
        removeCallbacks(resume);
        browse(false);
        center(false);
    }

    void dragging(boolean on) {
        if (dragging == on) return;
        dragging = on;
        if (on) follow();
        else holdUntil = SystemClock.uptimeMillis() + 260;
    }

    private long cue(int n) { return lines.optJSONObject(n).optLong("ms") + offset; }

    void time(long ms) {
        position = ms;
        if (synced && lyrics.getVisibility() == VISIBLE) {
            select(ms);
            if (!dragging) {
                removeCallbacks(tick);
                postDelayed(tick, 100);
            }
        }
    }

    private void sample() {
        removeCallbacks(tick);
        if (dragging || !synced || !lyrics.isShown() || getWindowVisibility() != VISIBLE) return;
        PlaybackService service = PlaybackService.active;
        long now = service == null ? -1 : service.lyricTime(id);
        if (now < 0) return;
        if (SystemClock.uptimeMillis() >= holdUntil) select(now);
        postDelayed(tick, 100);
    }

    @Override protected void onDetachedFromWindow() {
        removeCallbacks(tick);
        removeCallbacks(resume);
        removeCallbacks(recenter);
        browse(false);
        super.onDetachedFromWindow();
    }

    private void select(long ms) {
        position = ms;
        int low = 0, high = lines.length();
        while (low < high) {
            int middle = (low + high) >>> 1;
            if (cue(middle) <= ms) low = middle + 1;
            else high = middle;
        }
        if (active == low - 1) return;
        int old = active;
        active = low - 1;
        mark(old, false);
        mark(active, true);
        // The highlighted row is larger. Wait for ListView to measure it before centering.
        final boolean animate=!dragging&&active==old+1;
        post(()->center(animate));
    }

    private View visible(int n) {
        return lyrics.getChildAt(n + 1 - lyrics.getFirstVisiblePosition());
    }

    private void mark(int n, boolean lit) {
        if (n >= 0 && visible(n) instanceof Verse) ((Verse) visible(n)).highlight(lit);
    }

    private void center(boolean animate) {
        if (browsing || !synced || lines.length() == 0 || !lyrics.isShown() || lyrics.getHeight() == 0) return;
        int n = Math.max(0, active);
        View row = visible(n);
        int height;
        if (row != null) height = row.getHeight();
        else {
            View measure = adapter.getView(n, null, lyrics);
            measure.measure(MeasureSpec.makeMeasureSpec(lyrics.getWidth(), MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            height = measure.getMeasuredHeight();
        }
        int top = Math.max(0, (lyrics.getHeight() - height) / 2);
        if (animate && row != null && host.motion()) lyrics.smoothScrollBy(row.getTop() - top, 220);
        else lyrics.setSelectionFromTop(n + 1, top);
    }

    private final class Verse extends LinearLayout {
        final TextView text;
        Verse() {
            super(host);
            setGravity(Gravity.CENTER_VERTICAL);
            text = ui.label("", compact ? 19 : 22);
            text.setTypeface(ui.bold);
            text.setLetterSpacing(-.035f);
            text.setLineSpacing(0, 1.04f);
            addView(text, new LayoutParams(0, -2, 1));
        }
        void highlight(boolean lit) {
            text.setTextSize(lit?(compact?26:31):(compact?19:22));
            text.setTextColor(ui.ink);
            text.setAlpha(lit||!synced?1f:.64f);
            setActivated(lit);
        }
    }

    private final class Verses extends BaseAdapter {
        @Override public boolean areAllItemsEnabled() { return false; }
        @Override public boolean isEnabled(int n) { return synced; }
        @Override public int getCount() { return lines.length(); }
        @Override public JSONObject getItem(int n) { return lines.optJSONObject(n); }
        @Override public long getItemId(int n) { return n; }
        @Override public View getView(int n, View recycled, ViewGroup parent) {
            Verse row = recycled instanceof Verse ? (Verse) recycled : new Verse();
            int pad = dp(synced ? 11 : 6);
            row.setPadding(dp(3), pad, dp(3), pad);
            row.text.setText(getItem(n).optString("text"));
            row.highlight(n == active);
            return row;
        }
    }
}

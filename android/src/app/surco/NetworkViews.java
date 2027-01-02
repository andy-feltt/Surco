package app.surco;

import android.content.SharedPreferences;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.text.method.PasswordTransformationMethod;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

/** Native PC pairing and download controls. All state transitions run on the UI thread.
 *  PcClient transfers the audio and Engine installs and validates each file before ack. */
final class NetworkViews {
    private static final AtomicLong SEQUENCE = new AtomicLong();
    private static final int FILL = -1, WRAP = -2;
    private final MainActivity host;
    private final Ui ui;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final SharedPreferences prefs;
    private final LibrarySync sync;
    private final LanLink lan;
    private EditText address, key;
    private TextView finding, disconnect;
    private int discovery;
    private boolean filling;
    private final Set<String> local = new HashSet<>(), saved = new HashSet<>();
    private final HashMap<String,String> problems = new HashMap<>();
    private String base, code, draft, link, job, status = "", issue = "", transfer = "";
    private boolean connected, complete, paused, failed, destroyed, initialized, verifyingTransfer;
    private long checkRequest, workRequest;
    private int offset, listOffset;
    private JSONObject summary;
    private JSONArray items = new JSONArray();
    private LinearLayout notice, progress, recent;
    private JSONArray libraryTracks;
    private View action;
    private TextView repeat, stats, connectionPill;
    private TextView syncStatus, syncNow;
    private Switch syncToggle, animate, coverColors;
    private SeekBar crossfade;
    private TextView crossfadeValue;
    private boolean adjustingCrossfade;
    private EditText url;
    private final Runnable poll = this::pollJob;
    private final Runnable refresh = this::refreshConnection;

    NetworkViews(MainActivity host) {
        this.host = host;
        ui = host.ui;
        prefs = host.getSharedPreferences("surco_pc", 0);
        sync = Engine.get(host).sync;
        lan = Engine.get(host).lan;
        base = prefs.getString("base", "");
        code = prefs.getString("code", "");
        draft = link = prefs.getString("link", "");
        job = prefs.getString("job", "");
        paused = !link.isEmpty();
    }

    private int dp(float n) { return ui.dp(n); }
    private void add(LinearLayout parent, View child, int top) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(FILL, WRAP);
        lp.topMargin = dp(top);
        parent.addView(child, lp);
    }
    private void flex(LinearLayout parent, View child) {
        parent.addView(child, new LinearLayout.LayoutParams(0, WRAP, 1f));
    }
    private LinearLayout line() {
        LinearLayout row = ui.row();
        row.setGravity(Gravity.CENTER_VERTICAL);
        return row;
    }
    private void bold(TextView v) { v.setTypeface(ui.bold); }
    private TextView hint(String message) {
        TextView text = ui.label(message, 12);
        text.setTextColor(ui.muted);
        text.setLineSpacing(dp(1), 1.09f);
        return text;
    }
    private LinearLayout page(String heading, View trailing) {
        LinearLayout column = ui.column();
        column.setPadding(0, dp(10), 0, dp(24));
        LinearLayout row = line();
        TextView title = ui.title(heading, 30);
        title.setSingleLine(true);
        title.setHorizontallyScrolling(false);
        title.setAutoSizeTextTypeUniformWithConfiguration(18, 30, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
        row.addView(title, new LinearLayout.LayoutParams(0, dp(44), 1));
        row.addView(trailing);
        add(column, row, 0);
        return column;
    }
    private TextView sectionTitle(String name) {
        TextView title = ui.label(name.toUpperCase(new Locale("es")), 12);
        title.setLetterSpacing(.10f);
        bold(title);
        return title;
    }
    private LinearLayout section(LinearLayout parent, String heading) {
        LinearLayout block = ui.column();
        block.setBackground(ui.glass(32));
        block.setPadding(dp(17), dp(16), dp(17), dp(15));
        add(block, sectionTitle(heading), 0);
        add(block, bar(), 10);
        add(parent, block, 14);
        return block;
    }
    private void caption(LinearLayout parent, String s) {
        TextView title = ui.label(s, 12);
        bold(title);
        add(parent, title, 16);
    }
    private GradientDrawable outline(int color, int stroke, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setStroke(dp(1), stroke);
        drawable.setCornerRadius(dp(radius));
        return drawable;
    }
    private interface Changed { void change(String value); }
    private EditText field(String name, String value, boolean password, Changed changed) {
        EditText edit = new EditText(host);
        edit.setSingleLine(true);
        edit.setTextSize(14);
        edit.setTextColor(ui.ink);
        edit.setHintTextColor(ui.muted);
        edit.setHint(name);
        edit.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS |
                (password ? InputType.TYPE_TEXT_VARIATION_PASSWORD : InputType.TYPE_TEXT_VARIATION_URI));
        edit.setTypeface(ui.mono);
        edit.setImeOptions(EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        edit.setFilters(new InputFilter[]{new InputFilter.LengthFilter(password ? 128 : 4096)});
        edit.setBackground(outline(ui.field, ui.line, 24));
        edit.setPadding(dp(12), dp(9), dp(12), dp(9));
        edit.setMinHeight(dp(48));
        edit.setText(value);
        edit.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            public void onTextChanged(CharSequence s, int start, int before, int count) {}
            public void afterTextChanged(Editable s) { changed.change(s.toString().trim()); }
        });
        return edit;
    }
    private void keyboardOff() {
        View focus = host.getCurrentFocus();
        if (focus != null) {
            host.getSystemService(InputMethodManager.class).hideSoftInputFromWindow(focus.getWindowToken(), 0);
            focus.clearFocus();
        }
    }
    private TextView option(LinearLayout parent, String label, Runnable tap) {
        LinearLayout row = line();
        row.setMinimumHeight(dp(52));
        flex(row, ui.title(label, 14));
        TextView value = ui.label("", 13);
        bold(value);
        row.addView(value);
        row.addView(ui.imageButton("down", "", 25, 15, false, null));
        row.setOnClickListener(v -> tap.run());
        add(parent, row, 0);
        add(parent, bar(), 0);
        return value;
    }
    private Switch toggle(LinearLayout parent, String text, BooleanSupplier current, Runnable tap) {
        Switch item = new Switch(host);
        item.setText(text);
        item.setTextSize(14);
        item.setTypeface(ui.bold);
        item.setTextColor(ui.ink);
        item.setSwitchPadding(dp(6));
        // Use the same high-contrast track in every Android skin and theme.
        GradientDrawable track = ui.shape(ui.ink, 14, 0, 0);
        track.setSize(dp(48), dp(28));
        GradientDrawable knob = ui.shape(ui.ink, 10, 0, 0);
        knob.setSize(dp(20), dp(20));
        item.setTrackDrawable(track);
        item.setThumbDrawable(new InsetDrawable(knob, dp(4)));
        item.setSplitTrack(false);
        item.setSwitchMinWidth(dp(48));
        item.setMinHeight(dp(52));
        int[][] states = {{android.R.attr.state_checked}, {}};
        item.setTrackTintList(new ColorStateList(states, new int[]{ui.ink, ui.line}));
        item.setThumbTintList(new ColorStateList(states, new int[]{ui.onInk, ui.ink}));
        item.setChecked(current.getAsBoolean());
        item.setOnCheckedChangeListener((button, checked) -> {
            if (current.getAsBoolean() == checked) return;
            tap.run();
            // A switch with a confirmation step reflects the actual preference until accepted.
            button.setChecked(current.getAsBoolean());
        });
        add(parent, item, 0);
        return item;
    }
    void appearanceChanged() {
        if (coverColors != null) coverColors.setChecked(host.appearance.dynamic);
    }
    private View bar() {
        View b = new View(host);
        b.setBackgroundColor(ui.line);
        b.setMinimumHeight(Math.max(1, dp(0.7f)));
        return b;
    }
    private void crossfadeControl(LinearLayout page) {
        LinearLayout header = line();
        TextView label = ui.label("Crossfade", 14);
        label.setTypeface(ui.bold);
        flex(header, label);
        crossfadeValue = ui.label("", 12);
        crossfadeValue.setTypeface(ui.bold);
        crossfadeValue.setBackground(ui.shape(ui.ink, 22, 0, 0));
        crossfadeValue.setTextColor(ui.onInk);
        crossfadeValue.setPadding(dp(10), dp(4), dp(10), dp(4));
        header.addView(crossfadeValue);
        add(page, header, 15);
        LinearLayout row = line();
        row.addView(hint("0 s"));
        crossfade = new SeekBar(host);
        crossfade.setMax(12);
        crossfade.setContentDescription("Crossfade en segundos");
        crossfade.setThumbTintList(ColorStateList.valueOf(ui.ink));
        crossfade.setProgressTintList(ColorStateList.valueOf(ui.ink));
        crossfade.setProgressBackgroundTintList(ColorStateList.valueOf(ui.outline));
        row.addView(crossfade, new LinearLayout.LayoutParams(0, dp(48), 1));
        row.addView(hint("12 s"));
        add(page, row, 1);
        add(page, bar(), 0);
        adjustingCrossfade = false;
        showCrossfade(0);
        crossfade.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar bar, int seconds, boolean fromUser) {
                showCrossfade(seconds);
                // Keyboard and accessibility changes don't trigger the touch callbacks.
                if (fromUser && !adjustingCrossfade) host.send("crossfade", "seconds", seconds);
            }
            public void onStartTrackingTouch(SeekBar bar) { adjustingCrossfade = true; }
            public void onStopTrackingTouch(SeekBar bar) {
                adjustingCrossfade = false;
                host.send("crossfade", "seconds", bar.getProgress());
            }
        });
    }
    private void showCrossfade(int seconds) {
        crossfadeValue.setText(seconds == 0 ? "Desactivado" : seconds + " s");
    }
    View settings(JSONObject state) {
        LinearLayout page = page("Ajustes", ui.icon("close", "Cerrar ajustes", () -> host.go("back")));
        LinearLayout player = section(page, "Reproductor");
        coverColors = toggle(player, "Colores de la portada", () -> host.appearance.dynamic,
                () -> host.appearance.setDynamic(!host.appearance.dynamic));
        add(player, bar(), 0);
        animate = toggle(player, "Animar reproductor", host::motion, host::toggleMotion);
        add(player, bar(), 0);
        crossfadeControl(player);
        repeat = option(player, "Repetir", () -> host.send("repeat"));
        caption(player, "Tema");
        add(player, ui.themeChoice(), 8);
        add(player, ui.button("Personalizar reproductor", false, host::customize), 12);

        LinearLayout pc = section(page, "Conectar con la PC");
        add(pc, hint("Activa la sincronización en Windows y usa la misma red Wi-Fi. Surco volverá a buscar la PC si cambia su dirección."), 10);
        LinearLayout pair = line();
        flex(pair, ui.button("Vincular por QR", true, () -> {
            keyboardOff();
            discovery++;
            host.startActivityForResult(new Intent(host, QrScanner.class), QrScanner.SCAN);
        }));
        pair.addView(new View(host), dp(8), 1);
        flex(pair, ui.button("Buscar PC", false, this::searchPc));
        add(pc, pair, 12);
        finding = hint("");
        finding.setVisibility(View.GONE);
        add(pc, finding, 8);
        caption(pc, "Dirección de la PC");
        address = field("http://192.168.1.2:8787", base, false, s -> {
            if (filling) return;
            String server = s.replaceFirst("/+$", "");
            if (!server.isEmpty()) {
                if (!server.contains("://")) server = "http://" + server;
                if (!server.matches(".*:[0-9]+$")) server += ":8787";
            }
            if (!base.equals(server)) {
                base = server;
                changedSettings(false);
            }
        });
        add(pc, address, 6);
        caption(pc, "Clave de conexión");
        LinearLayout secret = line();
        key = field("Clave que muestra la PC", code, true, s -> {
            if (!filling && !code.equals(s)) { code = s; changedSettings(prefs.getBoolean("proof", false)); }
        });
        flex(secret, key);
        secret.addView(ui.icon("eye", "Mostrar u ocultar la clave", () -> {
            boolean hidden = key.getTransformationMethod() instanceof PasswordTransformationMethod;
            key.setTransformationMethod(hidden ? null : PasswordTransformationMethod.getInstance());
            key.setSelection(key.length());
        }), dp(44), dp(44));
        add(pc, secret, 6);
        key.setOnEditorActionListener((v, id, event) -> { connect(true); return true; });
        card(pc, true);
        disconnect = linkButton("Desvincular PC", this::forgetPc);
        disconnect.setVisibility(configured() ? View.VISIBLE : View.GONE);
        add(pc, disconnect, 0);
        add(pc, hint("La conexión local usa HTTP sin cifrar. Usa solo una red privada de confianza."), 8);

        LinearLayout library = section(page, "Biblioteca");
        syncToggle = toggle(library, "Sincronizar biblioteca", sync::enabled, this::toggleSync);
        add(library, hint("Comparte música, favoritas, letras, ajustes de tiempo y estadísticas al abrir Surco y cada 15 segundos mientras la app esté visible."), 0);
        syncStatus = hint("");
        add(library, syncStatus, 9);
        syncNow = ui.button("Sincronizar ahora", false, () -> {
            keyboardOff();
            sync.request();
            drawSync();
        });
        add(library, syncNow, 12);
        drawSync();
        add(library, bar(), 14);
        stats = ui.title("", 14);
        add(library, stats, 12);
        add(library, ui.button("Importar archivos Opus", false, () -> host.send("pick")), 12);
        add(library, hint("Tus canciones se guardan en el teléfono para escuchar sin conexión. Desinstalar Surco elimina estas copias."), 10);
        TextView credit = hint("Surco 1.9.0   ·   Rust + Opus");
        credit.setGravity(Gravity.CENTER);
        add(page, credit, 26);
        if (state != null) update(state);
        if (base.isEmpty() && code.isEmpty()) searchPc();
        return page;
    }

    private void discoveryStatus(String text) {
        if (finding == null) return;
        finding.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
        finding.setText(text);
        finding.setOnClickListener(null);
        finding.setTextColor(ui.muted);
    }

    private void searchPc() {
        keyboardOff();
        int round = ++discovery;
        discoveryStatus("Buscando Surco en esta red…");
        lan.search(found -> {
            if (destroyed || round != discovery || finding == null || !finding.isAttachedToWindow()) return;
            if (found.isEmpty()) {
                discoveryStatus("No encontramos una PC. Puedes escanear el QR o escribir los datos.");
                return;
            }
            if (found.size() == 1 && base.isEmpty() && code.isEmpty()) {
                chooseAddress(found.get(0));
                return;
            }
            if (found.contains(base) && configured()) {
                discoveryStatus("Tu PC está en esta red.");
                connect(true);
                if (found.size() == 1) return;
            }
            discoveryStatus("Elige una PC para vincular.");
            ui.dialog().setTitle("PC en esta red")
                    .setItems(found.toArray(new String[0]), (d, i) -> chooseAddress(found.get(i)))
                    .setNegativeButton("Cancelar", null).show();
        });
    }

    private void chooseAddress(String value) {
        if (value.equals(base) && configured()) { connect(true); return; }
        if (configured()) {
            // The saved key can prove the same PC after DHCP moves it. Never
            // send this key to a PC just because it appeared in a broadcast.
            int round = ++discovery;
            discoveryStatus("Comprobando si es tu PC…");
            lan.verifyPair(new LanLink.Pair(value, code), actual -> {
                if (destroyed || discovery != round || !finding.isAttachedToWindow()) return;
                if (actual != null && actual.equals(value)) {
                    discoveryStatus("Se encontró tu PC. Actualizando la dirección…");
                    connect(true);
                } else {
                    ui.dialog().setTitle("¿Cambiar de PC?")
                            .setMessage("Esta PC necesita otra clave. Para vincularla se detendrá la sincronización con la anterior.")
                            .setPositiveButton("Cambiar", (d, which) -> suggest(value))
                            .setNegativeButton("Cancelar", null).show();
                }
            });
        } else suggest(value);
    }

    private void suggest(String value) {
        if (configured()) clearRemoteHistory();
        fillPair(value, "");
        changedSettings(true);
        discoveryStatus("PC encontrada. Escribe la clave que aparece en Windows.");
    }

    void pair(String text) {
        LanLink.Pair pair = LanLink.parseQr(text);
        if (pair == null) { host.toast("Este QR no es de Surco."); return; }
        int round = ++discovery;
        discoveryStatus("Comprobando el QR con tu PC…");
        lan.verifyPair(pair, actual -> {
            if (destroyed || discovery != round || finding == null || !finding.isAttachedToWindow()) return;
            if (actual == null) {
                discoveryStatus("No pudimos verificar la PC. Revisa la red y vuelve a mostrar el QR en Windows.");
                return;
            }
            discoveryStatus("");
            ui.dialog().setTitle("¿Vincular con esta PC?")
                    .setMessage(actual + "\n\nAl sincronizar compartirás canciones, favoritas, letras y estadísticas con los equipos vinculados. Usa solo tu red privada.")
                    .setPositiveButton("Vincular y sincronizar", (d, i) -> acceptPair(actual, pair.key, true))
                    .setNeutralButton("Solo descargas", (d, i) -> acceptPair(actual, pair.key, false))
                    .setNegativeButton("Cancelar", null).show();
        });
    }

    private void acceptPair(String value, String secret, boolean share) {
        if (sync.enabled()) sync.enable(false);
        if (!secret.equals(code)) clearRemoteHistory();
        fillPair(value, secret);
        changedSettings(true);
        if (share) sync.enable(true);
        drawSync();
        connect(false);
        discoveryStatus("QR verificado. " + (share ? "Sincronización activada." : "Solo descargas."));
    }

    private void clearRemoteHistory() {
        host.send("stats_apply", "data", Engine.json("devices", new JSONArray()));
    }

    private void forgetPc() {
        ui.dialog().setTitle("¿Desvincular la PC?")
                .setMessage("Se olvidarán la clave, las transferencias pendientes y las estadísticas de otros equipos. Conservarás la música, las letras y las estadísticas de este teléfono.")
                .setNegativeButton("Cancelar", null)
                .setPositiveButton("Desvincular", (d, i) -> {
                    sync.enable(false);
                    forget();
                    clearRemoteHistory();
                    fillPair("", "");
                    changedSettings(false);
                    drawSync();
                }).show();
    }

    private void fillPair(String value, String secret) {
        base = value;
        code = secret;
        filling = true;
        if (address != null) address.setText(value);
        if (key != null) {
            key.setTransformationMethod(PasswordTransformationMethod.getInstance());
            key.setText(secret);
        }
        filling = false;
    }

    void onAddress(String value) {
        if (!value.equals(prefs.getString("base", "")) || !code.equals(prefs.getString("code", ""))) return;
        if (!value.equals(base)) {
            fillPair(value, code);
            discoveryStatus("Tu PC cambió de dirección. Ya se actualizó.");
        }
        drawConnection();
    }

    private void toggleSync() {
        keyboardOff();
        if (sync.enabled()) {
            sync.enable(false);
            drawSync();
            return;
        }
        if (!configured()) {
            host.toast("Escribe la dirección y la clave de la PC.");
            return;
        }
        ui.dialog().setTitle("¿Compartir tu biblioteca?")
                .setMessage("Surco enviará tus canciones, incluidos los archivos locales importados, tus favoritas, las letras, sus ajustes de tiempo y tus estadísticas a " + base
                        + ". Descargará las canciones que falten en el teléfono.\n\nLos equipos con acceso al servidor podrán recibir esas copias. Desactivar la sincronización o quitar una canción del teléfono conserva las copias de los demás equipos.")
                .setNegativeButton("Cancelar", null)
                .setPositiveButton("Activar", (d, i) -> {
                    sync.enable(true);
                    drawSync();
                }).show();
    }
    private void drawSync() {
        if (syncToggle == null) return;
        boolean enabled = sync.enabled();
        syncToggle.setChecked(enabled);
        syncStatus.setText(sync.status());
        syncStatus.setVisibility(enabled && !sync.status().isEmpty() ? View.VISIBLE : View.GONE);
        syncNow.setVisibility(enabled ? View.VISIBLE : View.GONE);
        syncNow.setEnabled(!sync.busy());
        syncNow.setAlpha(sync.busy() ? 0.5f : 1f);
    }
    void onSync(JSONObject event) {
        if (destroyed) return;
        drawSync();
        if (sync.enabled() && event.has("connected") && checkRequest == 0) {
            connected = event.optBoolean("connected");
            issue = connected ? "" : sync.status();
            drawConnection();
        }
    }
    View downloads() {
        connectionPill = ui.title("", 12);
        connectionPill.setMinHeight(dp(40));
        connectionPill.setPadding(dp(14), 0, dp(14), 0);
        connectionPill.setGravity(Gravity.CENTER);
        connectionPill.setBackground(ui.glass(30));
        connectionPill.setOnClickListener(v -> connect(true));
        LinearLayout page = page("Descargas", connectionPill);
        LinearLayout entry = line();
        entry.setBackground(ui.glass(34));
        entry.setPadding(dp(14), dp(6), dp(7), dp(6));
        View linkIcon = new View(host) {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas c) {
                super.onDraw(c);
                paint.setColor(ui.ink);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeCap(Paint.Cap.ROUND);
                paint.setStrokeWidth(dp(1.6f));
                c.translate(getWidth() * .5f, getHeight() * .5f);
                c.rotate(-45);
                c.drawRoundRect(-dp(10), -dp(4), dp(1), dp(4), dp(4), dp(4), paint);
                c.drawRoundRect(-dp(1), -dp(4), dp(10), dp(4), dp(4), dp(4), paint);
            }
        };
        entry.addView(linkIcon, dp(20), dp(20));
        url = field("Enlace de canción o playlist", draft, false, s -> draft = s);
        url.setBackground(null);
        url.setPadding(dp(9), 0, dp(6), 0);
        url.setMinHeight(dp(44));
        flex(entry, url);
        action = ui.imageButton("download", "Descargar en Opus", 44, 20, true, this::start);
        action.setBackground(ui.shape(ui.ink, 26, 0, 0));
        entry.addView(action);
        add(page, entry, 13);
        card(page, false);
        url.setOnEditorActionListener((v, id, event) -> {
            if (running() || paused) keyboardOff();
            else start();
            return true;
        });
        progress = ui.column();
        progress.setPadding(dp(16), dp(12), dp(16), dp(14));
        progress.setBackground(ui.glass(30));
        add(page, progress, 14);
        drawJob();
        recent = ui.column();
        add(page, recent, 15);
        drawRecent();
        add(page, hint("Pega un enlace de YouTube, YouTube Music o Spotify. Para Spotify se buscan coincidencias en YouTube y algunas pistas pueden variar o faltar. Descarga solo música que tengas permiso de guardar."), 12);
        add(page, ui.button("Importar archivos Opus", false, () -> host.send("pick")), 15);
        return page;
    }
    private void drawRecent() {
        recent.removeAllViews();
        if (libraryTracks == null) return;
        // Keep the preview bounded regardless of library size. Match Rust's download filter.
        ArrayList<JSONObject> newest = new ArrayList<>(6);
        for (int i = 0; i < libraryTracks.length(); i++) {
            JSONObject track = libraryTracks.optJSONObject(i);
            if (track == null) continue;
            String id = track.optString("id");
            if (!id.startsWith("yt") && !id.startsWith("sp")) continue;
            int pos = 0;
            while (pos < newest.size() && newest.get(pos).optLong("added") >= track.optLong("added")) pos++;
            if (pos < 5) {
                newest.add(pos, track);
                if (newest.size() > 5) newest.remove(5);
            }
        }
        LinearLayout header = line();
        flex(header, sectionTitle("Descargas recientes"));
        if (!newest.isEmpty()) header.addView(linkButton("Ver todas", host::showDownloads));
        add(recent, header, 0);
        if (newest.isEmpty()) add(recent, hint("Aquí verás las canciones guardadas desde un enlace."), 8);
        for (JSONObject track : newest) {
            LinearLayout row = line();
            row.setMinimumHeight(dp(62));
            row.setPadding(dp(8), 0, dp(8), 0);
            ImageView cover = new ImageView(host);
            ui.art(cover, track);
            row.addView(cover, dp(44), dp(44));
            LinearLayout metadata = ui.column();
            metadata.setPadding(dp(10), 0, dp(8), 0);
            TextView title = ui.title(track.optString("title"), 15);
            TextView artist = hint(track.optString("artist"));
            ui.single(title);
            ui.single(artist);
            add(metadata, title, 0);
            add(metadata, artist, 3);
            flex(row, metadata);
            row.addView(ui.imageButton("check", "Guardada", 24, 16, false, null));
            row.setOnClickListener(v -> host.details(track.optString("id")));
            add(recent, row, 0);
        }
    }
    void update(JSONObject state) {
        if (destroyed || state == null) return;
        JSONArray songs = state.optJSONArray("tracks");
        if (songs == null) return;
        libraryTracks = songs;
        if (recent != null && recent.isAttachedToWindow()) drawRecent();
        local.clear();
        long size = 0;
        for (int i = 0; i < songs.length(); i++) {
            JSONObject t = songs.optJSONObject(i);
            if (t == null) continue;
            local.add(t.optString("id"));
            size += t.optLong("bytes");
        }
        if (stats != null) {
            stats.setText(String.format(Locale.getDefault(), "%d %s · %.1f MB", songs.length(),
                    songs.length() == 1 ? "canción" : "canciones", size / 1048576.0));
            int mode = state.optInt("repeat");
            repeat.setText(mode == 2 ? "Una" : mode == 1 ? "Todas" : "No");
            animate.setChecked(host.motion());
            if (!adjustingCrossfade) crossfade.setProgress(state.optInt("crossfade"));
        }
        if (!initialized) {
            initialized = true;
            if (paused && configured()) connect(true);
        }
    }

    private boolean inSettings, resumeAfterCheck;
    private boolean configured() { return !base.isEmpty() && !code.isEmpty(); }
    private boolean running() { return !link.isEmpty() && !paused && !complete; }
    private void card(LinearLayout page, boolean settings) {
        inSettings = settings;
        notice = ui.column();
        if (!settings) {
            notice.setBackground(ui.glass(28));
            notice.setPadding(dp(16), dp(8), dp(16), dp(6));
        }
        add(page, notice, 14);
        drawConnection();
        if (configured() && !running()) connect(false);
        main.removeCallbacks(refresh);
        main.postDelayed(refresh, 30000);
    }
    private void refreshConnection() {
        if (!destroyed && notice != null && notice.isAttachedToWindow()) {
            if (notice.isShown() && configured() && !running() && !sync.enabled()) connect(false);
            main.postDelayed(refresh, 30000);
        }
    }
    private void drawConnection() {
        if (notice == null) return;
        notice.removeAllViews();
        boolean busy = checkRequest != 0;
        if (!inSettings) {
            connectionPill.setText(busy ? "Conectando…" : connected ? "✓  Conectado" : "Sin conexión");
            connectionPill.setEnabled(!busy);
            connectionPill.setContentDescription(connectionPill.getText() + (busy ? "" :
                    configured() ? ". Reintentar conexión" : ". Vincular una PC"));
            boolean show = !(connected && issue.isEmpty());
            notice.setVisibility(show ? View.VISIBLE : View.GONE);
            if (!show) return;
        }
        LinearLayout head = line();
        View led = new View(host);
        led.setBackground(outline(busy ? ui.warn : connected ? ui.good : ui.bad, 0x15000000, 6));
        head.addView(led, dp(10), dp(10));
        TextView status = ui.title(busy ? "Conectando…" : connected ? "PC conectada" :
                configured() ? "Sin conexión" : "Vincular con Windows", 16);
        status.setPadding(dp(10), 0, 0, 0);
        flex(head, status);
        add(notice, head, 0);
        String detail = !issue.isEmpty() ? issue : configured() ? base :
                inSettings ? "Escribe los dos datos para conectar." : "Configura la dirección y la clave de la PC en Ajustes.";
        add(notice, hint(detail), 6);
        LinearLayout actions = line();
        TextView retry = linkButton(!configured() && !inSettings ? "Vincular PC" :
                !connected && issue.isEmpty() && inSettings ? "Conectar" : "Reintentar conexión", () -> connect(true));
        retry.setEnabled(!busy);
        flex(actions, retry);
        if (!inSettings && configured()) actions.addView(linkButton("Ajustes", () -> host.go("settings")));
        add(notice, actions, 2);
    }
    private TextView linkButton(String label, Runnable tap) {
        TextView button = ui.label(label, 12);
        bold(button);
        button.setPaintFlags(button.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
        button.setMinHeight(dp(41));
        button.setGravity(Gravity.CENTER_VERTICAL);
        button.setOnClickListener(v -> tap.run());
        return button;
    }
    private void changedSettings(boolean proof) {
        discovery++;
        discoveryStatus("");
        if (disconnect != null) disconnect.setVisibility(configured() ? View.VISIBLE : View.GONE);
        // Sharing consent is specific to the selected PC and key.
        if (sync.enabled()) {
            sync.enable(false);
            drawSync();
            host.toast("Vuelve a activar la sincronización para compartir con esta PC.");
        }
        checkRequest = 0;
        connected = resumeAfterCheck = false;
        issue = "";
        if (running()) pause("La conexión cambió. Vuelve a conectar para continuar.");
        prefs.edit().putString("base", base).putString("code", code).putBoolean("proof", proof).apply();
        drawConnection();
    }
    private void connect(boolean manual) {
        if (manual) keyboardOff();
        if (!configured()) {
            if (manual) {
                if (!inSettings) host.go("settings");
                host.toast("Escribe la dirección y la clave de la PC.");
            }
            return;
        }
        if (manual && paused) resumeAfterCheck = true;
        if (checkRequest != 0) return;
        issue = "";
        checkRequest = request("/health");
        drawConnection();
    }
    private long request(String path) {
        long id = SEQUENCE.incrementAndGet();
        host.send("net", "req", id, "base", base, "key", code, "path", path, "url", link);
        return id;
    }
    private void start() {
        keyboardOff();
        if (running() || paused) return;
        if (draft.isEmpty()) { host.toast("Pega un enlace de YouTube o Spotify."); return; }
        if (!configured()) { connect(true); return; }
        forget();
        link = draft;
        paused = true;
        status = "Comprobando la conexión…";
        persist();
        drawJob();
        connect(true);
    }
    private void persist() {
        prefs.edit().putString("link", link).putString("job", job).putString("jobBase", base).apply();
    }
    private void resume() {
        if (!paused || link.isEmpty()) return;
        paused = false;
        if (!base.equals(prefs.getString("jobBase", ""))) job = "";
        problems.clear();
        saved.clear();
        status = "Consultando el enlace…";
        if (job.isEmpty()) workRequest = request("/jobs");
        else pollJob();
        drawJob();
    }
    private void pollJob() {
        if (running() && !destroyed && workRequest == 0 && !job.isEmpty())
            workRequest = request("/jobs/" + job);
    }
    private void pause(String explanation) {
        main.removeCallbacks(poll);
        workRequest = 0;
        verifyingTransfer = false;
        transfer = "";
        status = explanation;
        paused = true;
        drawJob();
    }
    private void forget() {
        main.removeCallbacks(poll);
        workRequest = 0;
        link = status = job = transfer = "";
        paused = complete = resumeAfterCheck = failed = verifyingTransfer = false;
        saved.clear();
        problems.clear();
        summary = null;
        items = new JSONArray();
        offset = listOffset = 0;
        prefs.edit().remove("job").remove("link").remove("jobBase").apply();
        drawJob();
    }
    void onNet(JSONObject event) {
        if (destroyed) return;
        long req = event.optLong("req", -1);
        JSONObject data = event.optJSONObject("data");
        String err = event.optString("error", "");
        if (data == null && err.isEmpty()) err = "Respuesta incompleta de la PC.";
        if (req == checkRequest && req > 0) {
            checkRequest = 0;
            connected = err.isEmpty() && data.optBoolean("ok") && "Surco".equals(data.optString("name"));
            issue = connected ? "" : err.isEmpty() ? "Servidor incompatible." : err;
            boolean retry = resumeAfterCheck;
            resumeAfterCheck = false;
            drawConnection();
            if (connected && sync.enabled() && !sync.busy()) sync.request();
            if (!connected && retry) pause(issue);
            if (connected && retry) resume();
            return;
        }
        if (req != workRequest || !running() || req <= 0) return;
        workRequest = 0;
        if (verifyingTransfer) {
            verifyingTransfer = false;
            if (err.isEmpty() && data.optBoolean("ok") && "Surco".equals(data.optString("name"))) {
                advance();
            } else {
                issue = err.isEmpty() ? "Servidor incompatible." : err;
                connected = false;
                drawConnection();
                pause(issue);
            }
            return;
        }
        if (!transfer.isEmpty()) {
            String id = transfer;
            transfer = "";
            if (err.isEmpty()) saved.add(id);
            else {
                // A failed audio request can mean either a lost network or one unavailable file.
                problems.put(id, err);
                verifyingTransfer = true;
                workRequest = request("/health");
                return;
            }
            advance();
            return;
        }
        if (!err.isEmpty()) {
            if (err.contains("enlace") || err.contains("inválid") || err.contains("disponible")) {
                failed = true;
                finish(err);
            } else {
                issue = err;
                connected = false;
                drawConnection();
                pause(err);
            }
            return;
        }
        if (job.isEmpty()) {
            job = data.optString("id");
            if (job.isEmpty()) {
                failed = true;
                finish("El servidor no devolvió una tarea.");
                return;
            }
            persist();
            pollJob();
            return;
        }
        summary = data;
        status = data.optString("message", "Preparando audio…");
        items = data.optJSONArray("items");
        if (items == null) items = new JSONArray();
        offset = 0;
        advance();
    }
    private void advance() {
        boolean itemErrors = false;
        while (offset < items.length()) {
            JSONObject t = items.optJSONObject(offset++);
            if (t == null) continue;
            String id = t.optString("id");
            if (!"ready".equals(t.optString("status")) || problems.containsKey(id)) continue;
            if (local.contains(id)) saved.add(id);
            if (saved.contains(id)) continue;
            transfer = id;
            workRequest = request("/audio/" + id);
            drawJob();
            return;
        }
        String state = summary.optString("status");
        if ("done".equals(state) || "error".equals(state)) {
            for (int i = 0; i < items.length(); ++i) {
                JSONObject t = items.optJSONObject(i);
                if (t != null && "error".equals(t.optString("status"))) itemErrors = true;
            }
            failed = itemErrors || !problems.isEmpty() || "error".equals(state) || saved.isEmpty();
            finish(status);
        } else {
            drawJob();
            main.postDelayed(poll, 1800);
        }
    }
    private void finish(String message) {
        complete = true;
        paused = false;
        status = message;
        prefs.edit().remove("job").remove("link").remove("jobBase").apply();
        drawJob();
        host.toast(failed ? "Revisa el resumen de descargas." : "Música guardada en el teléfono.");
    }
    private void playSession() {
        JSONArray ids = new JSONArray();
        for (int i = 0; i < items.length(); ++i) {
            JSONObject t = items.optJSONObject(i);
            if (t != null && saved.contains(t.optString("id"))) ids.put(t.optString("id"));
        }
        host.send("session", "ids", ids);
        host.go("player");
    }
    private void drawJob() {
        if (progress == null) return;
        action.setEnabled(link.isEmpty() || complete);
        action.setAlpha(action.isEnabled() ? 1f : 0.5f);
        progress.removeAllViews();
        progress.setVisibility(link.isEmpty() ? View.GONE : View.VISIBLE);
        if (link.isEmpty()) return;
        int total = summary == null ? 0 : Math.max(summary.optInt("total"), items.length());
        String title = paused ? "En pausa" : !complete ? "Descargando" : failed ? "Con incidencias" : "Descarga completa";
        LinearLayout row = line();
        flex(row, ui.title(title, 19));
        row.addView(ui.label(saved.size() + " / " + (total > 0 ? total : "…"), 12));
        add(progress, row, 8);
        ProgressBar bar = new ProgressBar(host, null, android.R.attr.progressBarStyleHorizontal);
        bar.setIndeterminate(total == 0 && !complete && !paused);
        bar.setMax(Math.max(1, total));
        bar.setProgress(saved.size());
        bar.setProgressTintList(ColorStateList.valueOf(ui.ink));
        bar.setIndeterminateTintList(ColorStateList.valueOf(ui.ink));
        bar.setProgressBackgroundTintList(ColorStateList.valueOf(ui.line));
        add(progress, bar, 6);
        add(progress, hint(status), 6);
        if (paused) add(progress, ui.button("Reanudar descarga", false, () -> connect(true)), 10);
        if (complete && failed) add(progress, ui.button("Reintentar descarga", false, () -> {
            url.setText(link);
            start();
        }), 10);
        if (complete && saved.size() > 1)
            add(progress, ui.button("Reproducir en orden de la lista", true, this::playSession), 10);
        if (complete && !saved.isEmpty())
            add(progress, ui.button("Ver canciones descargadas", false, host::showDownloads), 10);
        add(progress, ui.button(complete ? "Cerrar resumen" : "Detener transferencias al móvil", false, this::forget), 10);
        // Bound view creation even when the server reports thousands of tracks.
        int end = Math.min(listOffset + 15, items.length());
        if (items.length() > 15) {
            LinearLayout controls = line();
            if (listOffset > 0) controls.addView(linkButton("Anterior", () -> {listOffset -= 15; drawJob();}));
            TextView range = ui.label((listOffset+1) + "–" + end, 12);
            range.setGravity(Gravity.CENTER);
            flex(controls, range);
            if (end < items.length()) controls.addView(linkButton("Siguiente", () -> {listOffset += 15; drawJob();}));
            add(progress, controls, 10);
        }
        for (int i = listOffset; i < end; i++) {
            JSONObject t = items.optJSONObject(i);
            if (t == null) continue;
            String id = t.optString("id");
            TextView text = ui.label((i+1) + ". " + t.optString("title","Pista"), 12);
            bold(text);
            add(progress, text, 12);
            String message = t.optString("message");
            if (message.isEmpty()) message = t.optString("artist", "En cola");
            if (problems.containsKey(id)) message = problems.get(id);
            if (saved.contains(id)) message = "Guardada · " + t.optString("artist");
            if (id.equals(transfer)) message = "Copiando al teléfono…";
            add(progress, hint(message), 3);
            add(progress, bar(), 8);
        }
    }
    void destroy() {
        destroyed = true;
        main.removeCallbacksAndMessages(null);
    }
}

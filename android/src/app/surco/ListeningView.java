package app.surco;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** A report is assembled by the same Rust engine used on Windows. No network call
 * is needed to browse the local history or the last results of a successful sync. */
final class ListeningView extends ScrollView {
    private final MainActivity host;
    private final Ui ui;
    private final LinearLayout column;
    private String device = "";
    private int accent;

    ListeningView(MainActivity activity) {
        super(activity);
        host = activity;
        ui = host.ui;
        setVerticalScrollBarEnabled(false);
        column = ui.column();
        column.setPadding(host.side(), dp(10), host.side(), dp(24));
        addView(column, -1, -2);
        column.addView(ui.title("Estadísticas", 30));
        column.addView(muted("Leyendo tu historial…"));
    }

    void refresh() { host.send("stats", "deviceId", device); }
    private int dp(int n) { return ui.dp(n); }

    private void add(LinearLayout parent, View view, int top) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(top);
        parent.addView(view, lp);
    }

    private void flex(LinearLayout parent, View view) {
        parent.addView(view, new LinearLayout.LayoutParams(0, -2, 1));
    }

    private TextView muted(String label) {
        TextView text = ui.label(label, 12);
        text.setTextColor(ui.muted);
        return text;
    }

    private LinearLayout panel(String heading) {
        LinearLayout block = ui.column();
        block.setBackground(ui.glass(34));
        block.setPadding(dp(17), dp(16), dp(17), dp(16));
        TextView caption = ui.title(heading.toUpperCase(new Locale("es")), 12);
        caption.setLetterSpacing(.1f);
        block.addView(caption);
        add(column, block, 12);
        return block;
    }

    private void rule(LinearLayout parent) {
        View view = new View(host);
        view.setBackgroundColor(ui.line);
        view.setMinimumHeight(Math.max(1, ui.dp(.7f)));
        add(parent, view, 8);
    }

    private String duration(long ms) {
        long minutes = ms / 60000;
        if (minutes == 0) return ms > 0 && ms < 1000 ? "< 1 s" : (ms / 1000) + " s";
        return minutes < 60 ? minutes + " min" : (minutes / 60) + " h " + (minutes % 60) + " min";
    }

    private String clock(int hour) { return String.format(Locale.ROOT, "%02d:00", hour % 24); }

    private void select(String id) {
        device = id;
        scrollTo(0, 0);
        refresh();
    }

    private String name(JSONObject row) {
        String label = row.optString("label", "Equipo");
        if (row.optBoolean("local")) return label + " · Este teléfono";
        String id = row.optString("id");
        return label + (id.length() > 4 ? " · " + id.substring(id.length() - 4) : "");
    }

    void show(JSONObject report) {
        column.removeAllViews();
        accent = ui.ink;
        LinearLayout header = ui.row();
        TextView title = ui.title("Estadísticas", 30);
        title.setSingleLine(true);
        title.setHorizontallyScrolling(false);
        title.setAutoSizeTextTypeUniformWithConfiguration(17, 30, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
        header.addView(title, new LinearLayout.LayoutParams(0, dp(44), 1));
        add(column, header, 0);

        JSONArray devices = report.optJSONArray("devices");
        int count = devices == null ? 0 : devices.length();
        String[] ids = new String[count + 1], labels = new String[count + 1];
        int selected = 0;
        ids[0] = "";
        labels[0] = "Todos los dispositivos";
        for (int i = 0; i < count; i++) {
            JSONObject row = devices.optJSONObject(i);
            ids[i+1] = row.optString("id");
            labels[i+1] = name(row);
            if (device.equals(ids[i+1])) selected = i+1;
        }
        if (!device.isEmpty() && selected == 0) { select(""); return; }
        if (count > 1) {
            int now = selected;
            TextView chooser = ui.title(now == 0 ? "Todos" : "Equipo " + now, 12);
            chooser.setContentDescription("Ver estadísticas de " + labels[now]);
            chooser.setPadding(dp(13), 0, dp(13), 0);
            chooser.setGravity(Gravity.CENTER);
            chooser.setBackground(ui.glass(30));
            chooser.setOnClickListener(v -> ui.dialog().setTitle("Ver estadísticas de")
                    .setSingleChoiceItems(labels, now, (d, i) -> { d.dismiss(); select(ids[i]); })
                    .setNegativeButton("Cancelar", null).show());
            header.addView(chooser, -2, dp(40));
        }
        header.addView(ui.icon("retry", "Actualizar estadísticas", this::refresh));

        long ms = report.optLong("totalMs");
        LinearLayout total = panel("Tiempo de escucha");
        TextView value = ui.title(duration(ms), 34);
        value.setSingleLine(true);
        value.setHorizontallyScrolling(false);
        value.setAutoSizeTextTypeUniformWithConfiguration(16, 34, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
        total.addView(value, -1, dp(46));
        String scope = selected == 0 ? "En todos tus dispositivos" : labels[selected];
        add(total, muted(scope + (ms >= 3600000 ? " · " + ms / 60000 + " min" : "")), 0);
        if (ms > 0) habit(total, report.optJSONArray("hours"));
        rule(total);
        LinearLayout summary = ui.row();
        flex(summary, counter(report.optLong("plays"), "Reproducciones"));
        flex(summary, counter(report.optLong("skips"), "Saltos"));
        add(total, summary, 10);
        if (ms == 0) {
            add(column, muted("Escucha una canción para empezar. Aquí verás tus horarios y tus canciones más reproducidas."), 16);
            add(column, ui.button("Ir a la biblioteca", true, () -> host.go("library")), 14);
        } else {
            ranks("Más reproducidas", report.optJSONArray("tracks"), "plays",
                    "Se cuenta una reproducción al escuchar 30 segundos o la mitad de una pista más corta.");
            ranks("Artistas favoritos", report.optJSONArray("artists"), "ms", "Aún no hay artistas identificados.");
            ranks("Géneros predominantes", report.optJSONArray("genres"), "ms",
                    "Las canciones escuchadas aún no tienen una etiqueta de género.");
            ranks("Las que más saltas", report.optJSONArray("skipped"), "skips",
                    "No has saltado ninguna canción antes del 90 %.");
            evolution(report.optJSONArray("months"));
        }
        LinearLayout teams = panel("Por dispositivo");
        for (int i = 0; i < count; i++) {
            JSONObject row = devices.optJSONObject(i);
            String id = row.optString("id");
            rule(teams);
            LinearLayout block = ui.column();
            block.setPadding(0, dp(6), 0, dp(6));
            LinearLayout line = ui.row();
            TextView label = ui.label((device.equals(id) ? "✓  " : "") + name(row), 13);
            label.setTypeface(ui.bold);
            flex(line, label);
            line.addView(ui.label(duration(row.optLong("ms")), 12));
            add(block, line, 0);
            long plays = row.optLong("plays"), skips = row.optLong("skips");
            String played = plays == 1 ? "1 reproducción" : plays + " reproducciones";
            String skipped = skips == 1 ? "1 salto" : skips + " saltos";
            add(block, muted(played + " · " + skipped), 3);
            if (count > 1) block.setOnClickListener(v -> select(device.equals(id) ? "" : id));
            add(teams, block, 4);
        }
        add(column, muted("Tiempo de reproducción real, sin pausas ni avances. Los géneros se leen de las etiquetas de cada canción."), 14);
    }

    private LinearLayout counter(long n, String caption) {
        LinearLayout box = ui.column();
        box.addView(ui.title(Long.toString(n), 22));
        box.addView(muted(caption));
        return box;
    }

    private void ranks(String heading, JSONArray list, String field, String empty) {
        LinearLayout block = panel(heading);
        if (list == null || list.length() == 0) { add(block, muted(empty), 7); return; }
        long best = Math.max(1, list.optJSONObject(0).optLong(field));
        for (int i = 0; i < list.length(); i++) {
            JSONObject row = list.optJSONObject(i);
            long amount = row.optLong(field);
            String name = row.optString("name", row.optString("title", ""));
            String info = row.optString("artist");
            LinearLayout line = ui.row();
            boolean song = row.has("id");
            if (song) {
                rule(block);
                ImageView cover = new ImageView(host);
                JSONObject track = host.find(row.optString("id"));
                ui.art(cover, track);
                line.addView(cover, dp(36), dp(36));
                if (track != null) {
                    line.setMinimumHeight(dp(44));
                    line.setOnClickListener(v -> host.details(track.optString("id")));
                }
            } else {
                TextView index = ui.title(String.format(Locale.ROOT, "%02d", i+1), 15);
                line.addView(index, dp(28), -2);
            }
            LinearLayout text = ui.column();
            if (song) text.setPadding(dp(10), 0, 0, 0);
            TextView label = ui.label(name, 14);
            label.setTypeface(ui.bold);
            ui.single(label);
            text.addView(label);
            if (!info.isEmpty()) {
                TextView sub = muted(info);
                ui.single(sub);
                text.addView(sub);
            }
            flex(line, text);
            TextView result = ui.title("ms".equals(field) ? duration(amount) :
                    amount + (amount == 1 ? " vez" : " veces"), 12);
            result.setPadding(dp(6), 0, 0, 0);
            line.addView(result);
            add(block, line, song ? 7 : 12);
            if ("ms".equals(field)) {
                LinearLayout bar = ui.row();
                bar.setWeightSum(1);
                bar.setBackground(ui.shape(ui.line, 4, 0, 0));
                View fill = new View(host);
                fill.setBackground(ui.shape(accent, 4, 0, 0));
                bar.addView(fill, new LinearLayout.LayoutParams(0, dp(4), Math.max(.008f, (float) amount / best)));
                add(block, bar, 6);
            }
        }
    }

    private void habit(LinearLayout block, JSONArray hours) {
        if (hours == null || hours.length() != 24) return;
        int peak = 0;
        for (int i = 1; i < 24; i++) if (hours.optLong(i) > hours.optLong(peak)) peak = i;
        int most = peak;
        long high = Math.max(1, hours.optLong(peak));
        View chart = new View(host) {
            final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas canvas) {
                float w = getWidth() / 24f, h = getHeight();
                for (int i = 0; i < 24; i++) {
                    long n = hours.optLong(i);
                    paint.setColor(n == 0 ? ui.line : accent);
                    if (n > 0 && i != most) paint.setAlpha(105);
                    canvas.drawRoundRect(i*w + dp(1), h - Math.max(dp(n == 0 ? 3 : 6), h*n/high),
                            (i+1)*w - dp(1), h, dp(7), dp(7), paint);
                }
            }
        };
        chart.setPadding(0, dp(5), 0, 0);
        String[] detail = new String[24];
        for (int i = 0; i < detail.length; i++) detail[i] = clock(i) + "   ·   " + duration(hours.optLong(i));
        chart.setContentDescription("Ver tiempo de escucha por hora");
        chart.setOnClickListener(v -> ui.dialog().setTitle("Tiempo por hora")
                .setItems(detail, null).setNegativeButton("Cerrar", null).show());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(64));
        lp.topMargin = dp(14);
        block.addView(chart, lp);
        LinearLayout legend = ui.row();
        for (String hour : new String[]{"00", "06", "12", "18"}) flex(legend, muted(hour));
        add(block, legend, 4);
        add(block, muted("Hora habitual · " + clock(peak) + " – " + clock(peak + 1) + " · " + duration(high)), 6);
    }

    private void evolution(JSONArray months) {
        if (months == null || months.length() == 0) return;
        LinearLayout block = panel("Evolución de tus gustos");
        DateTimeFormatter pattern = DateTimeFormatter.ofPattern("MMM yyyy", new Locale("es"));
        for (int i = months.length() - 1; i >= 0; i--) {
            JSONObject row = months.optJSONObject(i);
            String month = row.optString("month");
            try { month = YearMonth.parse(month).format(pattern); } catch (RuntimeException ignored) {}
            String artist = row.optString("artist"), genre = row.optString("genre");
            LinearLayout line = ui.row();
            rule(block);
            TextView when = ui.label(month, 13);
            when.setTypeface(ui.bold);
            when.setTextColor(accent);
            flex(line, when);
            line.addView(ui.label(duration(row.optLong("ms")), 12));
            add(block, line, 12);
            if (!artist.isEmpty() || !genre.isEmpty()) {
                String summary = artist + (artist.isEmpty() || genre.isEmpty() ? "" : " · ") + genre;
                add(block, muted(summary), 3);
            }
        }
        if (months.length() == 1) add(block, muted("Aquí podrás comparar tu artista y género principales de cada mes."), 12);
    }
}

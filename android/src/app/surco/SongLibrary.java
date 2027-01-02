package app.surco;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** The Rust library owns order, search and selection. Android only binds visible rows. */
final class SongLibrary {
    private static final int FILL = ViewGroup.LayoutParams.MATCH_PARENT;
    private static final int WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;
    private static final String[] FILTERS = {"all", "favorites", "downloads", "local"};
    private static final String[] FILTER_NAMES = {"Todas", "Favoritas", "Descargas", "Importadas"};
    private static final String[] SORTS = {"recent", "old", "title", "artist", "long", "short"};
    private static final String[] SORT_NAMES = {"Más recientes", "Más antiguas", "Título A–Z",
            "Artista A–Z", "Mayor duración", "Menor duración"};
    private final MainActivity host;
    private final Ui ui;
    private final ListView list;
    private final TextView count;
    private final ImageView favorites,sort;
    private final LinearLayout play;
    private final ArrayList<JSONObject> songs = new ArrayList<>();
    private final Rows rows = new Rows();
    private String current = "", query = "";
    private boolean playing;
    private int filterIndex, sortIndex;

    SongLibrary(MainActivity host) {
        this.host = host;
        ui = host.ui;
        list = new ListView(host);
        list.setDivider(null);
        list.setSelector(new ColorDrawable(Color.TRANSPARENT));
        list.setVerticalScrollBarEnabled(false);
        list.setClipToPadding(false);
        list.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            int pad = Math.min(ui.dp(33), Math.max(ui.dp(16), Math.round((r - l) * .046f)));
            if (list.getPaddingLeft() != pad) list.setPadding(pad, 0, pad, ui.dp(24));
        });

        // A scrolling header leaves most of a small display available for search results.
        LinearLayout header = ui.column();
        header.setPadding(0, ui.dp(4), 0, ui.dp(3));
        LinearLayout heading = centeredRow();
        TextView title = ui.title("Biblioteca", 31);
        title.setSingleLine(true);
        title.setHorizontallyScrolling(false);
        title.setAutoSizeTextTypeUniformWithConfiguration(18, 31, 1,
                android.util.TypedValue.COMPLEX_UNIT_SP);
        heading.addView(title, new LinearLayout.LayoutParams(0, ui.dp(52), 1));
        heading.addView(ui.icon("folder", "Importar archivos Opus", () -> host.send("pick")));
        favorites=ui.imageButton("heart","Ver favoritas",44,20,false,
                () -> host.send("filter","filter",filterIndex==1?"all":"favorites"));
        sort=ui.imageButton("sort","Filtrar y ordenar",44,20,false,this::choices);
        heading.addView(favorites);
        heading.addView(sort);
        header.addView(heading, FILL, WRAP);
        LinearLayout caption = centeredRow();
        count = strong("", 12);
        count.setTextColor(ui.muted);
        caption.addView(count, new LinearLayout.LayoutParams(0, WRAP, 1));
        play = centeredRow();
        play.addView(mark("play", false, 12, 21));
        play.addView(strong("Reproducir", 12));
        play.setOnClickListener(v -> { if (!songs.isEmpty()) select(songs.get(0)); });
        caption.addView(play, WRAP, ui.dp(37));
        header.addView(caption, FILL, WRAP);
        list.addHeaderView(header, null, false);
        list.setHeaderDividersEnabled(false);
        list.setAdapter(rows);
    }

    View view() { return list; }

    void update(JSONObject state) {
        if (state == null || !state.has("tracks")) return;
        int f = Math.max(0, Arrays.asList(FILTERS).indexOf(state.optString("filter")));
        int s = Math.max(0, Arrays.asList(SORTS).indexOf(state.optString("sort")));
        String search = state.optString("query");
        boolean reset = f != filterIndex || s != sortIndex || !search.equals(query);
        filterIndex = f;
        sortIndex = s;
        query = search;
        favorites.setImageBitmap(ui.asset(f==1?"liked":"heart"));
        favorites.setColorFilter(f==1?ui.favorite:ui.ink);
        favorites.setContentDescription(f==1?"Ver todas":"Ver favoritas");
        favorites.setSelected(f==1);
        sort.setSelected(s!=0||f>1);
        sort.setBackground(sort.isSelected()?ui.glass(25):null);
        sort.setContentDescription("Filtrar y ordenar. "+FILTER_NAMES[f]+", "+SORT_NAMES[s]);
        current = state.optString("current");
        playing = state.optBoolean("playing");
        HashMap<String, JSONObject> index = new HashMap<>();
        JSONArray tracks = state.optJSONArray("tracks");
        if (tracks != null) for (int i = 0; i < tracks.length(); i++) {
            JSONObject t = tracks.optJSONObject(i);
            if (t != null) index.put(t.optString("id"), t);
        }
        songs.clear();
        JSONArray order = state.optJSONArray("order");
        if (order != null) for (int i = 0; i < order.length(); i++) {
            JSONObject t = index.get(order.optString(i));
            if (t != null) songs.add(t);
        }
        count.setText(songs.size() + (songs.size() == 1 ? " canción" : " canciones")
                +(f>0?" · "+FILTER_NAMES[f]:"")+(s>0?" · "+SORT_NAMES[s]:""));
        play.setEnabled(!songs.isEmpty());
        play.setAlpha(songs.isEmpty() ? .4f : 1f);
        rows.notifyDataSetChanged();
        if (reset) list.setSelection(0);
    }

    private void select(JSONObject t) {
        host.send("select", "id", t.optString("id"));
        host.go("player");
    }

    private LinearLayout centeredRow() {
        LinearLayout layout = ui.row();
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }

    private TextView strong(String text, int size) {
        TextView label = ui.label(text, size);
        label.setTypeface(ui.bold);
        label.setSingleLine(true);
        label.setEllipsize(TextUtils.TruncateAt.END);
        return label;
    }

    private View mark(String name, boolean inverted, int size, int width) {
        View glyph = ui.imageButton(name, "", width, size, inverted, null);
        glyph.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return glyph;
    }

    private void choices() {
        host.ui.dialog().setTitle("Biblioteca").setItems(new String[]{
                "Filtrar · "+FILTER_NAMES[filterIndex], "Ordenar · "+SORT_NAMES[sortIndex]},
                (dialog,which)->choose(which==0)).setNegativeButton("Cerrar",null).show();
    }
    private void choose(boolean byFilter) {
        ui.dialog().setTitle(byFilter?"Filtrar canciones":"Ordenar canciones")
            .setSingleChoiceItems(byFilter?FILTER_NAMES:SORT_NAMES,byFilter?filterIndex:sortIndex,(d,which)->{
                d.dismiss();
                host.send("filter",byFilter?"filter":"sort",byFilter?FILTERS[which]:SORTS[which]);
            }).setNegativeButton("Cancelar",null).show();
    }

    private View empty() {
        boolean filtered = filterIndex != 0 || !query.isEmpty();
        LinearLayout box = ui.column();
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(ui.dp(8), ui.dp(32), ui.dp(8), ui.dp(12));
        box.addView(ui.title("Sin canciones", 30), WRAP, WRAP);
        TextView hint = ui.label(filtered ? "No hay resultados para estos filtros."
                : "Importa un archivo Opus o descarga música desde tu PC.", 12);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, ui.dp(9), 0, ui.dp(21));
        box.addView(hint, FILL, WRAP);
        box.addView(ui.button(filtered ? "Ver todas" : "Añadir música", false, () -> {
            if (filtered) host.reset(); else host.go("downloads");
        }), FILL, ui.dp(48));
        return box;
    }

    private final class Rows extends BaseAdapter {
        @Override public int getCount() { return Math.max(1, songs.size()); }
        @Override public JSONObject getItem(int i) { return songs.isEmpty() ? null : songs.get(i); }
        @Override public long getItemId(int i) { return i; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public int getItemViewType(int i) { return songs.isEmpty() ? 1 : 0; }
        @Override public View getView(int i, View recycled, ViewGroup parent) {
            if (songs.isEmpty()) return empty();
            Row holder = recycled == null ? new Row() : (Row) recycled.getTag();
            holder.bind(songs.get(i));
            return holder.row;
        }
    }

    private final class Row {
        final LinearLayout row = centeredRow();
        final ImageView image = new ImageView(host);
        final TextView title = ui.title("", 16), artist = ui.label("", 13), time = strong("", 12);
        final ImageView heart;
        final View levels = mark("levels", false, 18, 26);
        JSONObject track;

        Row() {
            row.setTag(this);
            row.setPadding(ui.dp(8), ui.dp(9), ui.dp(2), ui.dp(9));
            row.addView(image, ui.dp(45), ui.dp(45));
            LinearLayout labels = ui.column();
            labels.setPadding(ui.dp(12), 0, ui.dp(4), 0);
            for (TextView text : new TextView[] {title, artist}) {
                text.setSingleLine(true);
                text.setEllipsize(TextUtils.TruncateAt.END);
                text.setIncludeFontPadding(false);
                labels.addView(text, FILL, WRAP);
            }
            artist.setTextColor(ui.muted);
            row.addView(labels, new LinearLayout.LayoutParams(0, WRAP, 1));
            heart=ui.imageButton("heart","Favorita",44,19,false,()->host.send("favorite","id",track.optString("id")));
            levels.setContentDescription("En reproducción");
            row.addView(levels);
            time.setTextColor(ui.muted);
            row.addView(time, WRAP, WRAP);
            row.addView(heart);
            row.setOnClickListener(v -> select(track));
            row.setOnLongClickListener(v->{host.details(track.optString("id"));return true;});
        }

        void bind(JSONObject t) {
            track = t;
            title.setText(t.optString("title"));
            artist.setText(t.optString("artist"));
            long seconds = t.optLong("duration") / 1000L;
            time.setText(String.format(Locale.ROOT, "%d:%02d", seconds / 60L, seconds % 60L));
            boolean active = playing && current.equals(t.optString("id"));
            boolean fav=t.optBoolean("favorite");
            heart.setImageBitmap(ui.asset(fav?"liked":"heart"));
            heart.setColorFilter(fav?ui.favorite:ui.ink);
            heart.setContentDescription((fav?"Quitar de favoritas ":"Añadir a favoritas ")+t.optString("title"));
            row.setBackground(current.equals(t.optString("id"))?ui.glass(36):null);
            levels.setVisibility(active ? View.VISIBLE : View.GONE);
            time.setVisibility(active ? View.GONE : View.VISIBLE);
            ui.art(image, t);
        }
    }
}

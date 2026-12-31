package app.surco;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.text.*;
import android.view.inputmethod.*;
import android.window.OnBackInvokedDispatcher;
import java.util.*;
import org.json.*;

public final class MainActivity extends Activity {
    static { System.loadLibrary("surco"); }
    static native String core(String filesDir, String json);
    private static final int PICK=17, PICK_LYRICS=18;
    private String lyricTarget="";
    Ui ui;
    Appearance appearance;
    private Engine engine;
    private NetworkViews network;
    private SongLibrary library;
    private QueueView queue;
    private ListeningView listening;
    private PlayerView player;
    private FrameLayout content,mini;
    private LinearLayout root;
    private EditText search;
    private TextView miniTitle,miniArtist;
    private ImageView cover,miniPlay;
    private View progress, appHeader;
    private String page="",previous="player";
    private boolean syncing;
    private JSONObject state=new JSONObject(), current;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable searchNow=()->send("filter","query",search.getText().toString());
    private int dp(float n){return ui.dp(n);}
    int side(){return dp(Math.max(16,Math.min(33,getResources().getConfiguration().screenWidthDp*.067f)));}
    boolean motion(){return getSharedPreferences("surco",0).getBoolean("motion",true);}
    void toggleMotion(){
        getSharedPreferences("surco",0).edit().putBoolean("motion",!motion()).apply();
        player.update(state,current);
    }
    void toast(String message){Toast.makeText(this,message,Toast.LENGTH_SHORT).show();}
    void send(String op,Object... fields){
        if("pick".equals(op)){pick();return;}
        JSONObject request=Engine.json(fields);
        try{request.put("op",op);}catch(JSONException bad){return;}
        if("net".equals(op))engine.network(request);
        else engine.command(request);
    }
    void playAction(String op){
        if(current==null&&state.has("tracks"))go("downloads");else send(op);
    }
    void swipeTrack(boolean next){
        JSONArray ids=state.optJSONArray("queue");
        if(ids==null||ids.length()==0)return;
        if(next){playAction("next");return;}
        // The normal Previous button restarts a track after 3.5 s. A swipe always changes it.
        for(int i=0;i<ids.length();i++){
            if(ids.optString(i).equals(state.optString("current"))){
                send("select","id",ids.optString((i+ids.length()-1)%ids.length()),"keep_queue",true);
                return;
            }
        }
    }
    void customize(){appearance.show();}
    void deckOptions(){
        if(current==null){customize();return;}
        String target=current.optString("id");
        ui.dialog().setTitle(current.optString("title")).setItems(
                new String[]{"Personalizar reproductor","Cola de reproducción","Mostrar letra","Opciones de canción"},
                (dialog,i)->{
                    if(i==0)customize();
                    else if(i==1)go("queue");
                    else if(i==2)player.showLyrics(true);
                    else details(target);
                }).setNegativeButton("Cerrar",null).show();
    }
    void appearanceChanged(){
        int accent=appearance.accent();
        progress.setBackgroundColor(accent);
        if(appearance.dynamic&&!ui.oled&&appearance.art!=null){
            root.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{appearance.tinted(.19f),appearance.tinted(.09f),ui.paper}));
        }else root.setBackgroundColor(ui.paper);
        mini.setBackgroundColor(ui.oled?ui.paper:appearance.dynamic&&appearance.art!=null?
                appearance.tinted(.14f):ui.panel);
        player.refreshStyle();
    }

    @Override public void onCreate(Bundle saved){
        boolean dark=Ui.prefersDark(this);
        // The APK is built with aapt2 without generating an R class.
        if(!dark)setTheme(getResources().getIdentifier("SurcoLightTheme","style",getPackageName()));
        super.onCreate(saved);
        ui=new Ui(this,dark);
        appearance=new Appearance(this);
        if(ui.oled){
            getWindow().setStatusBarColor(Color.BLACK);
            getWindow().setNavigationBarColor(Color.BLACK);
            getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.BLACK));
        }
        engine=Engine.get(this);
        engine.attach(this);
        network=new NetworkViews(this);
        root=ui.column();
        root.setBackgroundColor(ui.paper);
        root.setFocusableInTouchMode(true);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view,insets)->{
                Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|
                    WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                view.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        int height=getResources().getConfiguration().screenHeightDp;
        int pageWidth=getResources().getConfiguration().screenWidthDp>800?dp(800):-1;
        appHeader=header();
        root.addView(appHeader,pageWidth,dp(height<510?50:height<720?60:70));
        content=new FrameLayout(this);
        root.addView(content,new LinearLayout.LayoutParams(pageWidth,0,1));
        mini=miniPlayer();
        root.addView(mini,-1,dp(height<510?54:height<720?62:72));
        player=new PlayerView(this);
        library=new SongLibrary(this);
        setContentView(root);
        applySystemBars();
        root.requestFocus();
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
        previous=saved==null?"player":saved.getString("previous","player");
        if(saved!=null){
            lyricTarget=saved.getString("lyricTarget","");
            player.showLyrics(saved.getBoolean("lyrics"));
        }
        go(saved==null?"player":saved.getString("page","player"));
        send("init");
    }
    @Override protected void onSaveInstanceState(Bundle saved){
        super.onSaveInstanceState(saved);saved.putString("page",page);saved.putString("previous",previous);
        saved.putString("lyricTarget",lyricTarget);saved.putBoolean("lyrics",player.showingLyrics());
    }
    private void applySystemBars(){
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController bars=getWindow().getInsetsController();
            if(bars==null)return;
            int flags=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            bars.setSystemBarsAppearance(ui.dark?0:flags,flags);
        }else{
            int flags=ui.dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            getWindow().getDecorView().setSystemUiVisibility(flags);
        }
    }
    private LinearLayout header(){
        LinearLayout row=ui.row();row.setPadding(side(),dp(3),side()-dp(9),0);
        boolean small=getResources().getConfiguration().screenWidthDp<380;
        TextView brand=ui.label("SURCO",small?14:16);
        brand.setTypeface(ui.press);brand.setLetterSpacing(-.045f);brand.setOnClickListener(v->go("player"));
        brand.setPadding(0,dp(4),dp(small?10:16),0);row.addView(brand,-2,-1);
        LinearLayout pill=ui.row();
        pill.setBackground(ui.shape(ui.dark?ui.field:ui.paper,40,ui.ink,1.6f));
        pill.setPadding(dp(4),0,dp(7),0);
        ImageView glass=ui.imageButton("search","Buscar",29,16,false,()->{
            search.requestFocus();getSystemService(InputMethodManager.class).showSoftInput(search,0);
        });
        pill.addView(glass);
        search=new EditText(this);search.setSingleLine(true);search.setBackground(null);
        search.setTextSize(getResources().getConfiguration().screenWidthDp<355?10:11);
        search.setTypeface(ui.bold);search.setHint(small?"Buscar":"Canción o artista");
        search.setHintTextColor(ui.muted);search.setTextColor(ui.ink);
        search.setPadding(0,0,0,0);
        search.setFilters(new InputFilter[]{new InputFilter.LengthFilter(160)});
        search.setImeOptions(EditorInfo.IME_ACTION_SEARCH|EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        search.setOnFocusChangeListener((v,focus)->{if(focus)go("library");});
        search.setOnClickListener(v->go("library"));
        search.setOnEditorActionListener((v,id,e)->{hideKeys();return true;});
        search.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(Editable s){
                if(!syncing){main.removeCallbacks(searchNow);main.postDelayed(searchNow,140);}
            }
        });
        pill.addView(search,new LinearLayout.LayoutParams(0,-1,1));
        row.addView(pill,new LinearLayout.LayoutParams(0,dp(33),1));
        row.addView(new Space(this),dp(8),1);
        row.addView(ui.icon("settings","Ajustes",()->go("settings")));
        return row;
    }
    private FrameLayout miniPlayer(){
        FrameLayout box=new FrameLayout(this);box.setBackgroundColor(ui.panel);
        LinearLayout row=ui.row();row.setPadding(side(),0,Math.max(dp(6),side()-dp(10)),0);
        LinearLayout song=ui.row();song.setOnClickListener(v->go("player"));
        song.setOnLongClickListener(v->{go("queue");return true;});
        cover=new ImageView(this);song.addView(cover,dp(43),dp(43));
        LinearLayout labels=ui.column();labels.setGravity(Gravity.CENTER_VERTICAL);
        labels.setPadding(dp(9),0,dp(2),0);
        miniTitle=ui.title("Surco",22);miniArtist=ui.label("Opus",11);
        ui.single(miniTitle);ui.single(miniArtist);miniArtist.setTextColor(ui.muted);
        labels.addView(miniTitle,-1,-2);labels.addView(miniArtist,-1,-2);
        song.addView(labels,new LinearLayout.LayoutParams(0,-1,1));
        row.addView(song,new LinearLayout.LayoutParams(0,-1,1));
        miniPlay=ui.imageButton("play","Reproducir",48,23,false,()->playAction("toggle"));
        row.addView(miniPlay);
        row.addView(ui.imageButton("next","Siguiente",48,23,false,()->playAction("next")));
        box.addView(row,-1,-1);
        View line=new View(this);line.setBackgroundColor(ui.line);box.addView(line,-1,1);
        progress=new View(this);progress.setBackgroundColor(ui.ink);progress.setPivotX(0);
        progress.setScaleX(0);box.addView(progress,-1,dp(1.6f));
        return box;
    }
    private void hideKeys(){
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(root.getWindowToken(),0);
        root.requestFocus();
    }
    void readingLyrics(boolean reading){
        appHeader.setVisibility(page.equals("player")&&reading?View.GONE:View.VISIBLE);
    }
    void go(String dest){
        if("back".equals(dest))dest=previous;
        if(dest.equals(page))return;
        if("settings".equals(dest)&&!page.isEmpty()&&!"stats".equals(page))previous=page;
        if(!dest.equals("library")||!search.hasFocus())hideKeys();
        page=dest;
        content.removeAllViews();
        boolean playingView=page.equals("player");
        readingLyrics(player.showingLyrics());
        mini.setVisibility(playingView||page.equals("settings")?View.GONE:View.VISIBLE);
        if(playingView){content.addView(player,-1,-1);player.update(state,current);}
        else if(page.equals("stats")){
            if(listening==null)listening=new ListeningView(this);
            content.addView(listening,-1,-1);listening.refresh();
        }
        else if(page.equals("library")){content.addView(library.view(),-1,-1);library.update(state);}
        else if(page.equals("queue")){
            if(queue==null)queue=new QueueView(this);
            content.addView(queue,-1,-1);queue.update(state);
        }
        else {
            ScrollView scroll=new ScrollView(this);
            scroll.setVerticalScrollBarEnabled(false);
            scroll.setPadding(side(),0,side(),0);
            scroll.addView(page.equals("settings")?network.settings(state):network.downloads(),-1,-2);
            content.addView(scroll,-1,-1);
        }
    }
    private void setSearch(String value){
        main.removeCallbacks(searchNow);
        syncing=true;search.setText(value);syncing=false;
    }
    void reset(){setSearch("");send("filter","query","","filter","all");}
    void showDownloads(){setSearch("");send("filter","query","","filter","downloads");go("library");}
    private JSONObject find(String id){
        JSONArray a=state.optJSONArray("tracks");
        if(a!=null)for(int i=0;i<a.length();i++){
            JSONObject song=a.optJSONObject(i);
            if(song!=null&&id.equals(song.optString("id")))return song;
        }
        return null;
    }
    void details(String id){
        JSONObject song=find(id);if(song==null)return;
        String name=song.optString("title");
        String info=song.optString("artist")+" · Opus · "+String.format(Locale.getDefault(),"%.1f MB",song.optLong("bytes")/1048576d);
        String fav=song.optBoolean("favorite")?"Quitar de favoritas":"Añadir a favoritas";
        ui.dialog().setTitle(name+"\n"+info)
            .setItems(new String[]{"Reproducir",fav,"Quitar de la biblioteca"},(d,index)->{
                if(index==0){send("select","id",id);go("player");}
                else if(index==1)send("favorite","id",id);
                else ui.dialog().setTitle("¿Quitar esta canción?")
                    .setMessage("Se borrará la copia de este teléfono y no volverá al sincronizar. El original y las copias de otros equipos se conservan.")
                    .setNegativeButton("Cancelar",null).setPositiveButton("Quitar",(dialog,k)->send("remove","id",id)).show();
            }).setNegativeButton("Cerrar",null).show();
    }
    void deliver(String text){
        if(isDestroyed())return;
        try{
            JSONObject e=new JSONObject(text);
            switch(e.optString("type")){
                case "state":
                    if(state.optBoolean("playing")&&e.optString("action").equals("none")&&
                            e.optString("current").equals(state.optString("current")))e.put("position",state.optLong("position"));
                    state=e;current=find(e.optString("current"));
                    appearance.bind(current);
                    if(!search.hasFocus()&&!search.getText().toString().equals(e.optString("query")))setSearch(e.optString("query"));
                    if(page.equals("library"))library.update(e);
                    if(page.equals("queue"))queue.update(e);
                    if(page.equals("player"))player.update(e,current);
                    network.update(e);
                    ui.art(cover,current);
                    miniTitle.setText(current==null?"Sin canciones":current.optString("title"));
                    miniArtist.setText(current==null?"Abre Descargas":current.optString("artist"));
                    miniPlay.setImageBitmap(ui.asset(e.optBoolean("playing")?"pause":"play"));
                    miniPlay.setContentDescription(e.optBoolean("playing")?"Pausar":"Reproducir");
                    updatePosition(e.optLong("position"),current==null?0:current.optLong("duration"));
                    if(e.has("warning"))toast(e.optString("warning"));
                    break;
                case "time":
                    if(e.has("id")&&!e.optString("id").equals(state.optString("current")))break;
                    state.put("position",e.optLong("position"));
                    updatePosition(e.optLong("position"),e.optLong("duration"));break;
                case "error":if(page.equals("queue"))queue.update(state);toast(e.optString("message"));break;
                case "net":network.onNet(e);break;
                case "stats":if(page.equals("stats"))listening.show(e);break;
                case "sync":
                    network.onSync(e);
                    if(page.equals("stats")&&e.optBoolean("connected"))listening.refresh();
                    break;
                case "address":network.onAddress(e.optString("base"));break;
                case "lyrics_changed":
                    String changedId=e.optString("id");
                    if(player.showingLyrics()&&changedId.equals(state.optString("current")))
                        engine.lyrics.refresh(changedId);
                    break;
                case "picked":
                    int count=e.optInt("count"),bad=e.optInt("errors");
                    if(count+bad>0)toast(count+" importadas"+(bad>0?" · "+bad+" sin importar":""));
                    if(count>0){reset();go("library");}break;
            }
        }catch(JSONException ex){toast("No se pudo abrir la biblioteca.");}
    }
    private void updatePosition(long ms,long dur){
        if(page.equals("player"))player.time(ms,dur);
        progress.setScaleX(dur<=0?0:Math.min(1f,ms/(float)dur));
    }
    private void pick() {

        // Some document providers report .opus as application/octet-stream.
        Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try { startActivityForResult(open, PICK); }
        catch (RuntimeException ex) { engine.error("No se pudo abrir el selector de archivos."); }
    }

    void pickLyrics(String id) {
        // Providers disagree on the MIME type for .lrc, including application/octet-stream.
        Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_TITLE, "Letra .lrc o .txt");
        lyricTarget = id;
        try { startActivityForResult(open, PICK_LYRICS); }
        catch (RuntimeException ex) {
            lyricTarget = "";
            toast("No se pudo abrir el selector de letras.");
        }
    }

    void onLyrics(JSONObject result) {
        if (isDestroyed()) return;
        player.onLyrics(result);
        if (result.optBoolean("imported")) {
            if ("plain".equals(result.optString("kind")))
                toast("Letra guardada sin tiempos. Usa un LRC para seguir cada verso.");
            else toast(engine.sync.enabled() ? "Letra guardada. Se enviará al sincronizar."
                    : "Letra guardada. Activa la sincronización para compartirla.");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == QrScanner.SCAN) {
            if (result == RESULT_OK && data != null) network.pair(data.getStringExtra("pair"));
            return;
        }
        if (request == PICK_LYRICS) {
            String target = lyricTarget;
            lyricTarget = "";
            if (result == RESULT_OK && !target.isEmpty() && data != null && data.getData() != null) {
                // The player may have advanced while the documents picker was on screen.
                player.importing(target);
                engine.lyrics.pick(target, data.getData());
            }
            return;
        }
        if (request != PICK) return;
        ArrayList<Uri> files = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData selected = data.getClipData();
            if (selected != null) {
                for (int i = 0; i < selected.getItemCount(); i++) {
                    Uri uri = selected.getItemAt(i).getUri();
                    if (uri != null) files.add(uri);
                }
            } else if (data.getData() != null) files.add(data.getData());
        }
        engine.importPicked(files);
    }


    @Override public void onBackPressed(){handleBack();}
    private void handleBack(){
        if(search.hasFocus()){hideKeys();return;}
        if(page.equals("settings"))go(previous);
        else if(page.equals("stats"))go("settings");
        else if(page.equals("queue"))go("player");
        else if(page.equals("library")&&search.length()>0)reset();
        else if(page.equals("player")&&player.showingLyrics())player.backFromLyrics();
        else if(page.equals("library"))moveTaskToBack(true);
        else go("library");
    }
    @Override protected void onStart(){super.onStart();engine.sync.foreground(true);}
    @Override protected void onStop(){engine.sync.foreground(false);super.onStop();}
    @Override protected void onPause(){engine.savePosition();super.onPause();}
    @Override protected void onDestroy(){
        main.removeCallbacksAndMessages(null);
        engine.detach(this);appearance.close();network.destroy();ui.destroy();super.onDestroy();
    }
}

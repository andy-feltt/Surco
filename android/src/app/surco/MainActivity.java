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
    private TextView miniTitle,miniArtist,heading;
    private LinearLayout navigation, browseHeader, nowHeader;
    private ImageView headerAction;
    LiquidGlass.Wallpaper wallpaper;
    private final String[] routes={"library","stats","downloads","settings"};
    private boolean smallHeight,keyboard;
    private String statsBack="library";
    private ImageView cover,miniPlay;
    private View progress, appHeader;
    private String page="",previous="player";
    private boolean syncing;
    private JSONObject state=new JSONObject(), current;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable searchNow=()->send("filter","query",search.getText().toString());
    private int dp(float n){return ui.dp(n);}
    int side(){return dp(Math.max(15,Math.min(31,getResources().getConfiguration().screenWidthDp*.046f)));}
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
        wallpaper.invalidateSelf();
        progress.setBackgroundColor(appearance.accent());
        if(network!=null)network.appearanceChanged();
        player.refreshStyle();
        // Full-player lenses sample the wallpaper even if their own state did not change.
        nowHeader.getChildAt(0).invalidate();
        nowHeader.getChildAt(2).invalidate();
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
        wallpaper=new LiquidGlass.Wallpaper(ui);
        root.setBackground(wallpaper);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        root.setFocusableInTouchMode(true);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view,insets)->{
                Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|
                    WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                view.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                boolean visible=insets.isVisible(WindowInsets.Type.ime());
                if(keyboard!=visible&&navigation!=null){
                    keyboard=visible;
                    updateBars();
                }
                return WindowInsets.CONSUMED;
            });
        }
        int height=getResources().getConfiguration().screenHeightDp;
        int pageWidth=getResources().getConfiguration().screenWidthDp>800?dp(800):-1;
        smallHeight=height<510;
        appHeader=header();
        root.addView(appHeader,pageWidth,dp(smallHeight?46:height<720?54:62));
        content=new FrameLayout(this);
        root.addView(content,new LinearLayout.LayoutParams(pageWidth,0,1));
        mini=miniPlayer();
        navigation=navbar();
        root.addView(mini,dock(pageWidth,smallHeight?48:58,smallHeight?4:8));
        root.addView(navigation,dock(pageWidth,smallHeight?46:60,smallHeight?4:10));
        player=new PlayerView(this);
        library=new SongLibrary(this);
        setContentView(root);
        applySystemBars();
        root.requestFocus();
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
        previous=saved==null?"player":saved.getString("previous","player");
        if(saved!=null){
            statsBack=saved.getString("statsBack","library");
            lyricTarget=saved.getString("lyricTarget","");
            player.showLyrics(saved.getBoolean("lyrics"));
        }
        go(saved==null?"player":saved.getString("page","player"));
        send("init");
    }
    @Override protected void onSaveInstanceState(Bundle saved){
        super.onSaveInstanceState(saved);saved.putString("page",page);saved.putString("previous",previous);
        saved.putString("statsBack",statsBack);saved.putString("lyricTarget",lyricTarget);saved.putBoolean("lyrics",player.showingLyrics());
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
    private LinearLayout.LayoutParams dock(int width,int height,int bottom){
        int inset=dp(10);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(width<0?width:width-2*inset,dp(height));
        lp.setMargins(inset,0,inset,dp(bottom));
        return lp;
    }
    private FrameLayout header(){
        FrameLayout header=new FrameLayout(this);
        nowHeader=ui.row();
        nowHeader.setPadding(side(),0,side(),0);
        View dismiss=ui.icon("down","Cerrar reproductor",()->{
            if(player.showingLyrics())player.showLyrics(false);
            else go("library");
        });
        dismiss.setBackground(ui.lens(24));nowHeader.addView(dismiss);
        heading=ui.label("SONANDO AHORA",11);
        heading.setLetterSpacing(.12f);heading.setGravity(Gravity.CENTER);heading.setTypeface(ui.press);
        ui.single(heading);nowHeader.addView(heading,new LinearLayout.LayoutParams(0,-1,1));
        View options=ui.imageButton("settings","Ajustes",44,21,false,()->go("settings"));
        options.setBackground(ui.lens(24));nowHeader.addView(options);
        header.addView(nowHeader,-1,-1);

        LinearLayout row=browseHeader=ui.row();
        row.setPadding(side(),0,side(),0);
        boolean small=getResources().getConfiguration().screenWidthDp<380;
        LinearLayout mark=ui.row();
        mark.setOnClickListener(v->go("player"));
        mark.setContentDescription("Surco, abrir reproductor");
        mark.addView(new Logo(this,ui.ink),dp(28),dp(28));
        TextView brand=ui.title("surco",25);
        brand.setLetterSpacing(-.065f);brand.setTypeface(ui.press);
        brand.setPadding(dp(5),0,dp(small?9:15),0);mark.addView(brand,-2,-1);
        row.addView(mark,-2,-1);
        LinearLayout pill=ui.row();
        pill.setBackground(ui.glass(32));
        pill.setPadding(dp(4),0,dp(7),0);
        ImageView glass=ui.imageButton("search","Buscar",29,16,false,()->{
            search.requestFocus();getSystemService(InputMethodManager.class).showSoftInput(search,0);
        });
        pill.addView(glass);
        search=new EditText(this);search.setSingleLine(true);search.setBackground(null);
        search.setTextSize(getResources().getConfiguration().screenWidthDp<355?12:13);
        search.setTypeface(ui.medium);search.setHint(small?"Buscar":"Canción o artista");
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
        row.addView(pill,new LinearLayout.LayoutParams(0,dp(40),1));
        row.addView(new Space(this),dp(8),1);
        headerAction=ui.imageButton("queue","Cola",44,21,false,()->go(page.equals("queue")?"settings":"queue"));
        headerAction.setBackground(ui.glass(25));
        row.addView(headerAction);
        header.addView(browseHeader,-1,-1);
        return header;
    }
    private static final class Logo extends View{
        private final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path mark=new Path();
        Logo(Context host,int color){
            super(host);
            mark.moveTo(2,11);mark.cubicTo(4,4,10,1,17,4);
            mark.moveTo(7,20);mark.cubicTo(14,23,20,20,22,13);
            mark.moveTo(3,16);mark.cubicTo(9,18,11,7,21,9);
            mark.moveTo(5,11);mark.cubicTo(10,11,11,5,18,5);
            mark.moveTo(6,19);mark.cubicTo(13,19,14,12,19,12);
            pen.setStyle(Paint.Style.STROKE);pen.setStrokeWidth(2.8f);
            pen.setStrokeCap(Paint.Cap.ROUND);pen.setColor(color);
        }
        @Override protected void onDraw(Canvas canvas){
            canvas.save();
            canvas.scale(getWidth()/24f,getHeight()/24f);
            canvas.drawPath(mark,pen);canvas.restore();
        }
    }
    private LinearLayout navbar(){
        LinearLayout bar=ui.row();
        bar.setBackground(ui.glass(36));
        bar.setPadding(dp(4),dp(4),dp(4),dp(4));
        String[] names={"Biblioteca","Estadísticas","Descargas","Ajustes"};
        String[] icons={"library","levels","download","settings"};
        for(int i=0;i<routes.length;i++){
            String id=routes[i];
            LinearLayout tab=smallHeight?ui.row():ui.column();
            tab.setGravity(Gravity.CENTER);
            tab.setContentDescription(names[i]);
            tab.setOnClickListener(v->{hideKeys();go(id);});
            tab.setFocusable(true);
            ImageView icon=ui.imageButton(icons[i],"",24,19,false,null);
            icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            tab.addView(icon);
            TextView title=ui.label(names[i],11);
            title.setTypeface(ui.bold);title.setGravity(Gravity.CENTER);
            title.setSingleLine(true);title.setHorizontallyScrolling(false);
            title.setAutoSizeTextTypeUniformWithConfiguration(8,smallHeight?12:11,1,android.util.TypedValue.COMPLEX_UNIT_SP);
            if(smallHeight)title.setPadding(dp(3),0,0,0);
            tab.addView(title,smallHeight?-2:-1,dp(17));
            bar.addView(tab,new LinearLayout.LayoutParams(0,-1,1));
        }
        return bar;
    }
    private FrameLayout miniPlayer(){
        FrameLayout box=new FrameLayout(this);box.setBackground(ui.glass(36));box.setClipToOutline(true);
        LinearLayout row=ui.row();row.setPadding(dp(9),0,dp(6),0);
        LinearLayout song=ui.row();song.setOnClickListener(v->go("player"));
        song.setOnLongClickListener(v->{go("queue");return true;});
        cover=new ImageView(this);song.addView(cover,dp(40),dp(40));
        LinearLayout labels=ui.column();labels.setGravity(Gravity.CENTER_VERTICAL);
        labels.setPadding(dp(9),0,dp(2),0);
        miniTitle=ui.title("Surco",15);miniArtist=ui.label("Opus",12);
        ui.single(miniTitle);ui.single(miniArtist);miniArtist.setTextColor(ui.muted);
        labels.addView(miniTitle,-1,-2);labels.addView(miniArtist,-1,-2);
        song.addView(labels,new LinearLayout.LayoutParams(0,-1,1));
        row.addView(song,new LinearLayout.LayoutParams(0,-1,1));
        miniPlay=ui.imageButton("play","Reproducir",40,20,true,()->playAction("toggle"));
        miniPlay.setBackground(ui.shape(ui.ink,24,0,0));
        row.addView(miniPlay);
        row.addView(new Space(this),dp(5),1);
        ImageView skip=ui.imageButton("next","Siguiente",40,19,false,()->playAction("next"));
        skip.setBackground(ui.shape(ui.panel,24,0,0));row.addView(skip);
        box.addView(row,-1,-1);

        progress=new View(this);progress.setBackgroundColor(ui.ink);progress.setPivotX(0);
        progress.setScaleX(0);
        FrameLayout.LayoutParams line=new FrameLayout.LayoutParams(-1,dp(1.5f),Gravity.BOTTOM);
        line.setMargins(dp(29),0,dp(29),0);
        box.addView(progress,line);
        return box;
    }
    private void hideKeys(){
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(root.getWindowToken(),0);
        root.requestFocus();
    }
    void readingLyrics(boolean reading){
        boolean playerOpen=page.equals("player");
        nowHeader.setVisibility(playerOpen?View.VISIBLE:View.GONE);
        browseHeader.setVisibility(playerOpen?View.GONE:View.VISIBLE);
        heading.setText(reading?"LETRA":"SONANDO AHORA");
        nowHeader.getChildAt(0).setContentDescription(reading?"Ocultar letra":"Cerrar reproductor");
        wallpaper.player(playerOpen&&!reading);
        boolean queueOpen=page.equals("queue");
        headerAction.setImageBitmap(ui.asset(queueOpen?"settings":"queue"));
        headerAction.setContentDescription(queueOpen?"Ajustes":"Cola de reproducción");
        updateBars();
    }
    private void updateBars(){
        boolean playerOpen=page.equals("player");
        mini.setVisibility(playerOpen||page.equals("settings")||keyboard?View.GONE:View.VISIBLE);
        navigation.setVisibility(playerOpen||keyboard?View.GONE:View.VISIBLE);
        for(int i=0;i<routes.length;i++){
            View tab=navigation.getChildAt(i);
            boolean active=routes[i].equals(page);
            tab.setSelected(active);
            tab.setBackground(active?ui.shape(ui.panel,34,0,0):null);
        }
    }
    void go(String dest){
        if("back".equals(dest))dest=previous;
        if(dest.equals(page))return;
        if("settings".equals(dest)&&!page.isEmpty()&&!"stats".equals(page))previous=page;
        if("stats".equals(dest)&&!page.isEmpty())statsBack=page;
        if(!dest.equals("library")||!search.hasFocus())hideKeys();
        page=dest;
        content.removeAllViews();
        boolean playingView=page.equals("player");
        readingLyrics(player.showingLyrics());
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
    JSONObject find(String id){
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
        else if(page.equals("stats"))go(statsBack);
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

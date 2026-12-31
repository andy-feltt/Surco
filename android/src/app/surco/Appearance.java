package app.surco;

import android.app.Dialog;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;

/** The player and its live preview use the same preferences, artwork and renderer. */
final class Appearance {
    private static final String[] MODELS={"Tocadiscos","Casete","CD","Portada"};
    private static final String[] BASES={"Clásico","Moderno","Madera","Metálico","Minimalista"};
    private static final String[] DISCS={"Negro","Transparente","Rojo","Blanco","Multicolor","Ilustrado"};
    private final MainActivity host;
    private final SharedPreferences prefs;
    private final Ui ui;
    private String bound="";
    private Dialog dialog;
    private LinearLayout options;
    private View preview;
    private int dominant;
    int model,base,vinyl;
    boolean dynamic,label;
    Bitmap art;
    String title="SURCO";
    Appearance(MainActivity host){
        this.host=host;ui=host.ui;
        prefs=host.getSharedPreferences("surco",0);
        model=prefs.getInt("model",0);
        base=prefs.getInt("base",0);
        vinyl=prefs.getInt("vinyl",0);
        dynamic=prefs.getBoolean("dynamic",false);
        label=prefs.getBoolean("label",false);
    }
    private int dp(float n){return ui.dp(n);}
    // Favor vivid midtones. A dark or white border should not dominate the palette.
    private static int dominant(Bitmap img){
        double[] score=new double[24];
        long[] red=new long[24],green=new long[24],blue=new long[24];
        int[] count=new int[24];
        float[] hsv=new float[3];
        int best=0;
        for(int y=1;y<48;y+=2)for(int x=1;x<48;x+=2){
            int c=img.getPixel(img.getWidth()*x/48,img.getHeight()*y/48);
            if(Color.alpha(c)<128)continue;
            Color.colorToHSV(c,hsv);
            int i=(int)(hsv[0]/15)%24;
            double w=.03+hsv[1]*hsv[1]*hsv[2];
            score[i]+=w;
            red[i]+=Color.red(c);green[i]+=Color.green(c);blue[i]+=Color.blue(c);
            count[i]++;
        }
        for(int i=1;i<24;i++)if(score[i]>score[best])best=i;
        int n=Math.max(1,count[best]);
        return Color.rgb((int)(red[best]/n),(int)(green[best]/n),(int)(blue[best]/n));
    }
    static int mix(int a,int b,float x){
        return Color.rgb(Math.round(Color.red(a)*(1-x)+Color.red(b)*x),
                Math.round(Color.green(a)*(1-x)+Color.green(b)*x),
                Math.round(Color.blue(a)*(1-x)+Color.blue(b)*x));
    }
    int tinted(float weight){return mix(ui.paper,dominant,weight);}
    int accent(){
        if(!dynamic||art==null)return ui.ink;
        // Keep a strong light/dark contrast even for monochrome covers.
        int tint=dominant;
        for(int i=0;i<8&&(ui.dark?Color.luminance(tint)<.49:Color.luminance(tint)>.125);i++)
            tint=mix(tint,ui.ink,.18f);
        return tint;
    }
    void bind(JSONObject track){
        String id=track==null?"":track.optString("id");
        title=track==null?"SURCO":track.optString("title","SURCO");
        if(id.equals(bound))return;
        bound=id;art=null;
        refresh();
        ui.playerCover(track,img->{
            if(!bound.equals(id))return;
            art=img;dominant=dominant(img);refresh();
        });
    }
    private void refresh(){
        host.appearanceChanged();
        if(preview!=null){
            preview.setBackground(ui.shape(dynamic&&art!=null&&!ui.oled?tinted(.16f):ui.paper,16,ui.line,1));
            preview.invalidate();
        }
    }
    private void save(){
        prefs.edit().putInt("model",model).putInt("base",base).putInt("vinyl",vinyl)
            .putBoolean("label",label).putBoolean("dynamic",dynamic).apply();
        refresh();
    }
    private LinearLayout.LayoutParams weight(){
        return new LinearLayout.LayoutParams(0,-2,1);
    }
    private TextView caption(String title){
        TextView text=ui.label(title,13);text.setTypeface(ui.bold);
        text.setPadding(0,dp(13),0,dp(4));
        options.addView(text,-1,-2);
        return text;
    }
    private void choices(String title,String[] names,int chosen,int columns,java.util.function.IntConsumer change){
        caption(title);
        for(int start=0;start<names.length;start+=columns){
            LinearLayout row=ui.row();
            for(int i=start;i<start+columns;i++){
                if(i>=names.length){row.addView(new Space(host),weight());continue;}
                int index=i;
                boolean on=i==chosen;
                TextView v=ui.label(names[i],12);
                v.setTypeface(ui.bold);v.setSelected(on);v.setGravity(Gravity.CENTER);
                v.setSingleLine(true);v.setHorizontallyScrolling(false);
                v.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);
                v.setTextColor(on?ui.onInk:ui.ink);
                v.setBackground(ui.shape(on?ui.ink:ui.panel,10,ui.line,on?0:1));
                v.setPadding(dp(3),0,dp(3),0);
                v.setOnClickListener(view->{if(!on){change.accept(index);save();renderOptions();}});
                LinearLayout.LayoutParams lp=weight();
                lp.height=dp(42);lp.setMargins(dp(2),dp(3),dp(2),dp(3));
                row.addView(v,lp);
            }
            options.addView(row,-1,-2);
        }
    }
    private void toggle(String name,boolean selected,java.util.function.Consumer<Boolean> set){
        Switch v=new Switch(host);
        v.setText(name);v.setTextSize(13);v.setTypeface(ui.bold);v.setTextColor(ui.ink);
        v.setChecked(selected);v.setSwitchPadding(dp(5));
        v.setThumbTintList(ColorStateList.valueOf(ui.ink));
        v.setTrackTintList(new ColorStateList(new int[][]{{android.R.attr.state_checked},{}},
                new int[]{ui.dark?0xff478c68:0xff74b28b,ui.line}));
        v.setOnCheckedChangeListener((button,on)->{set.accept(on);save();});
        options.addView(v,-1,dp(48));
    }
    private void renderOptions(){
        options.removeAllViews();
        choices("Reproductor",MODELS,model,2,i->model=i);
        toggle("Colores de la portada",dynamic,b->dynamic=b);
        if(model==0){
            toggle("Carátula en el vinilo",label,b->label=b);
            choices("Vinilo",DISCS,vinyl,2,i->vinyl=i);
            choices("Tocadiscos",BASES,base,2,i->base=i);
        }
    }
    void close(){if(dialog!=null)dialog.dismiss();}
    void show(){
        if(dialog!=null)return;
        Dialog box=dialog=new Dialog(host);
        box.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout column=ui.column();
        column.setPadding(dp(16),dp(6),dp(16),dp(12));
        LinearLayout header=ui.row();
        header.addView(ui.title("Personalizar",34),weight());
        header.addView(ui.icon("close","Cerrar personalización",box::dismiss));
        column.addView(header,-1,dp(54));
        int w=host.getResources().getDisplayMetrics().widthPixels;
        int h=host.getResources().getDisplayMetrics().heightPixels;
        int width=Math.min(w-dp(20),dp(500)),height=Math.min(h-dp(92),dp(810));
        ScrollView scroll=new ScrollView(host);
        LinearLayout body=ui.column();
        options=ui.column();
        preview=new View(host){
            private final DeckArt artView=new DeckArt(host);
            @Override protected void onDraw(Canvas c){
                super.onDraw(c);
                artView.draw(c,getWidth(),getHeight(),0,.4f);
            }
        };
        boolean shortView=height<dp(470);
        (shortView?body:column).addView(preview,-1,shortView?dp(145):Math.min(dp(205),height/4));
        body.addView(options,-1,-2);
        scroll.addView(body,-1,-2);
        column.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        column.addView(ui.button("Listo",true,box::dismiss),-1,dp(47));
        box.setContentView(column);
        box.setOnDismissListener(d->{preview=null;options=null;dialog=null;});
        box.getWindow().setBackgroundDrawable(ui.shape(ui.paper,21,ui.line,1));
        box.show();
        box.getWindow().setLayout(width,Math.max(dp(174),height));
        renderOptions();refresh();
    }
}
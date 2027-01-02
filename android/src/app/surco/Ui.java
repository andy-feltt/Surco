package app.surco;

import android.app.AlertDialog;
import android.content.res.Configuration;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.util.LruCache;
import android.view.*;
import android.widget.*;
import android.text.TextUtils;
import java.io.*;
import java.util.concurrent.*;
import org.json.JSONObject;

final class Ui {
    final MainActivity host;
    final Typeface pixel, mono, bold, press, medium;
    final boolean dark, oled;
    final int favorite, paper, ink, onInk, muted, line, panel, field, outline, wave, good, warn, bad;
    final LruCache<String,Bitmap> cache=new LruCache<String,Bitmap>(24*1024*1024) {
        @Override protected int sizeOf(String k,Bitmap b){ return b.getAllocationByteCount(); }
    };
    private final ExecutorService images=Executors.newSingleThreadExecutor();

    static boolean prefersDark(MainActivity host){
        String theme=host.getSharedPreferences("surco",0).getString("theme","dark");
        if("system".equals(theme))
            return (host.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        return !"light".equals(theme);
    }
    Ui(MainActivity context,boolean dark){
        host=context;
        this.dark=dark;
        oled="oled".equals(host.getSharedPreferences("surco",0).getString("theme","dark"));
        paper=oled?Color.BLACK:dark?0xff171731:0xffebeff8;
        ink=dark?Color.WHITE:0xff101126;
        onInk=dark?0xff0d0f20:Color.WHITE;
        muted=dark?0xdbffffff:0xcf111127;
        line=dark?0x32ffffff:0x301d2044;
        panel=dark?0x26ffffff:0x94ffffff;
        field=dark?0x480d1025:0xaaffffff;
        outline=dark?0x85ffffff:0x72212640;
        wave=dark?0x55ffffff:0x550e1028;
        favorite=dark?0xffffb6d1:0xffb31252;
        good=dark?0xffa3ffd7:0xff005537;
        warn=dark?0xffffd297:0xff763d00;
        bad=dark?0xffffb1ac:0xff8b1527;
        mono=font(470); medium=font(590); bold=font(700); pixel=font(760); press=font(810);
    }
    AlertDialog.Builder dialog(){return new AlertDialog.Builder(host);}
    RadioGroup themeChoice(){
        RadioGroup choices=new RadioGroup(host);
        choices.setOrientation(RadioGroup.HORIZONTAL);
        choices.setBackground(glass(30));
        int edge=dp(4);
        choices.setPadding(edge,edge,edge,edge);
        String selected=host.getSharedPreferences("surco",0).getString("theme","dark");
        String[] modes={"light","dark","oled","system"}, labels={"Claro","Oscuro","OLED","Sistema"};
        for(int i=0;i<modes.length;i++){
            String mode=modes[i];
            boolean active=mode.equals(selected);
            RadioButton item=new RadioButton(host);
            item.setId(View.generateViewId());
            item.setButtonDrawable(null);
            item.setPadding(dp(3),0,dp(3),0);
            item.setGravity(Gravity.CENTER);
            item.setText(labels[i]);item.setTypeface(bold);
            item.setSingleLine(true);item.setHorizontallyScrolling(false);
            item.setAutoSizeTextTypeUniformWithConfiguration(9,12,1,android.util.TypedValue.COMPLEX_UNIT_SP);
            item.setTextColor(active?onInk:ink);
            item.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44777777),
                    shape(active?ink:Color.TRANSPARENT,25,0,0),shape(-1,25,0,0)));
            item.setOnClickListener(v->{
                if(active)return;
                host.getSharedPreferences("surco",0).edit().putString("theme",mode).apply();
                host.recreate();
            });
            choices.addView(item,new RadioGroup.LayoutParams(0,dp(44),1));
            if(active)choices.check(item.getId());
        }
        return choices;
    }
    void destroy(){images.shutdownNow();cache.evictAll();}
    private Typeface font(int weight){
        Typeface face=new Typeface.Builder(host.getAssets(),"fonts/dm-sans.ttf")
                .setFontVariationSettings("'wght' "+weight).build();
        return face!=null?face:(weight>=600?Typeface.DEFAULT_BOLD:Typeface.DEFAULT);
    }
    LiquidGlass glass(float radius){return new LiquidGlass(this,radius,false);}
    LiquidGlass lens(float radius){return new LiquidGlass(this,radius,true);}
    int dp(float n){return Math.round(host.getResources().getDisplayMetrics().density*n);}
    TextView label(String text,int size){
        TextView v=new TextView(host);
        v.setText(text);v.setTypeface(mono);v.setTextColor(ink);v.setTextSize(size);
        v.setIncludeFontPadding(false);v.setGravity(Gravity.CENTER_VERTICAL);
        return v;
    }
    TextView title(String text,int size){
        TextView v=label(text,size);v.setTypeface(pixel);v.setLetterSpacing(-.045f);return v;
    }
    void single(TextView v){v.setSingleLine(true);v.setEllipsize(TextUtils.TruncateAt.END);}
    LinearLayout row(){
        LinearLayout v=new LinearLayout(host);
        v.setGravity(Gravity.CENTER_VERTICAL);
        v.setOrientation(LinearLayout.HORIZONTAL);return v;
    }
    LinearLayout column(){
        LinearLayout v=new LinearLayout(host);v.setOrientation(LinearLayout.VERTICAL);return v;
    }
    GradientDrawable shape(int fill,float radius,int stroke,float line){
        GradientDrawable bg=new GradientDrawable();
        bg.setColor(fill);bg.setCornerRadius(dp(radius));
        if(line>0)bg.setStroke(dp(line),stroke);return bg;
    }
    TextView button(String text,boolean filled,Runnable action){
        TextView v=label(text,13);v.setTypeface(bold);v.setTextColor(filled?onInk:ink);
        v.setMinHeight(dp(47));v.setPadding(dp(8),dp(8),dp(8),dp(8));v.setGravity(Gravity.CENTER);
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x55888888),
            filled?shape(ink,50,0,0):glass(50),shape(-1,50,0,0)));
        if(action!=null)v.setOnClickListener(a->action.run());return v;
    }
    Bitmap asset(String name){
        Bitmap bmp=cache.get(name);
        if(bmp==null){
            try(InputStream in=host.getAssets().open("ui/"+name+".png")) {
                bmp=BitmapFactory.decodeStream(in);
                if(bmp!=null)cache.put(name,bmp);
            }catch(IOException e){return null;}
        }return bmp;
    }
    ImageView imageButton(String name,String desc,int size,int icon,boolean inverted,Runnable action){
        ImageView v=new ImageView(host);
        v.setImageBitmap(asset(name));v.setScaleType(ImageView.ScaleType.FIT_CENTER);
        v.setContentDescription(desc);v.setColorFilter(inverted?onInk:ink);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));
        int p=dp((size-icon)/2f);v.setPadding(p,p,p,p);
        if(action!=null){
            v.setFocusable(true);v.setOnClickListener(a->action.run());
            v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44777777),null,shape(-1,size/2f,0,0)));
        }return v;
    }
    View icon(String name,String desc,Runnable action){return imageButton(name,desc,44,23,false,action);}
    void art(ImageView v,JSONObject track){
        String id=track==null?"":track.optString("id");
        String key="cover-"+id;
        if(key.equals(v.getTag(ART_TAG)))return;
        v.setTag(ART_TAG,key);
        v.setScaleType(ImageView.ScaleType.CENTER_CROP);
        v.setBackground(shape(line,99,0,0));v.setClipToOutline(true);
        Bitmap ready=cache.get(key);
        v.setImageBitmap(ready!=null?ready:asset("fallback"));
        if(ready!=null||id.isEmpty()||(!id.startsWith("demo")&&!track.optBoolean("cover")))return;
        images.execute(()->{
            BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;
            try(InputStream input=cover(id)){ BitmapFactory.decodeStream(input,null,opts); }
            catch(IOException ex){return;}
            opts.inJustDecodeBounds=false;opts.inSampleSize=1;
            while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>280)opts.inSampleSize*=2;
            try(InputStream input=cover(id)){
                Bitmap bmp=BitmapFactory.decodeStream(input,null,opts);
                if(bmp==null)return;
                cache.put(key,bmp);
                v.post(()->{if(key.equals(v.getTag(ART_TAG)))v.setImageBitmap(bmp);});
            }catch(IOException ignored){}
        });
    }
    // Separate from the small list thumbnails. Only the active song needs a large image.
    void playerCover(JSONObject track,java.util.function.BiConsumer<Bitmap,Bitmap> ready){
        if(track==null)return;
        String id=track.optString("id");
        if(!id.startsWith("demo")&&!track.optBoolean("cover"))return;
        images.execute(()->{
            BitmapFactory.Options opts=new BitmapFactory.Options();
            opts.inJustDecodeBounds=true;
            try(InputStream in=cover(id)){BitmapFactory.decodeStream(in,null,opts);}
            catch(IOException ignored){return;}
            if(opts.outWidth<=0||opts.outHeight<=0)return;
            opts.inJustDecodeBounds=false;
            opts.inSampleSize=1;
            while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>1024)opts.inSampleSize*=2;
            try(InputStream in=cover(id)){
                Bitmap image=BitmapFactory.decodeStream(in,null,opts);
                if(image==null)return;
                Bitmap blur=oled?null:LiquidGlass.blur(image);
                host.runOnUiThread(()->{if(!host.isDestroyed())ready.accept(image,blur);});
            }catch(IOException ignored){}
        });
    }
    private InputStream cover(String id)throws IOException{
        if(id.startsWith("demo"))return host.getAssets().open("covers/"+id+".jpg");
        return new FileInputStream(new File(host.getFilesDir(),id+".jpg"));
    }
    private static final int ART_TAG=0x7f0f0011;
}

package app.surco;

import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.view.View;

/**
 * Glass and wallpaper share the same crop. Blur is calculated once per cover on
 * the loader, so Android 8 and newer use the same surface without screen grabs.
 */
final class LiquidGlass extends Drawable {
    private final Ui ui;
    private final float radius;
    private final RectF shape=new RectF();
    private final Paint fill=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint rim=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint light=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path clip=new Path();
    private final int[] offset=new int[2];
    private final boolean frost;

    LiquidGlass(Ui ui,float radius,boolean frost){
        this.ui=ui;
        this.radius=ui.dp(radius);
        this.frost=frost;
        rim.setStyle(Paint.Style.STROKE);
        rim.setStrokeWidth(Math.max(1f,ui.dp(1.1f)));
        light.setStyle(Paint.Style.STROKE);
        light.setStrokeWidth(ui.dp(3));
    }
    private float corner(){
        return Math.max(0,Math.min(radius,Math.min(shape.width(),shape.height())*.5f));
    }
    @Override protected void onBoundsChange(Rect bounds){
        if(bounds.isEmpty())return;
        shape.set(bounds);
        shape.inset(rim.getStrokeWidth()/2,rim.getStrokeWidth()/2);
        float h=shape.height();
        float w=shape.width();
        fill.setShader(new LinearGradient(0,0,w*.24f,h,
            ui.dark?new int[]{0x50faf8ff,0x21ebeaff,0x15d6dcff,0x38ffffff}
                   :new int[]{0xcaffffff,0x70ffffff,0x4be6e7ff,0x98ffffff},
            new float[]{0,.38f,.74f,1},Shader.TileMode.CLAMP));
        rim.setShader(new LinearGradient(0,0,w,h,
            ui.dark?new int[]{0xdeffffff,0x56efedff,0x26e9eaff,0x86ffffff}
                   :new int[]{0xffffffff,0x92ffffff,0x482c335e,0xe2ffffff},
            new float[]{0,.4f,.72f,1},Shader.TileMode.CLAMP));
        light.setShader(new LinearGradient(0,0,0,h,
            new int[]{0x30ffffff,0x00ffffff,0x11ffffff,0x28ffffff},
            new float[]{0,.19f,.84f,1},Shader.TileMode.CLAMP));
        clip.rewind();clip.addRoundRect(shape,corner(),corner(),Path.Direction.CW);
    }
    @Override public void draw(Canvas c){
        if(shape.isEmpty())return;
        float r=corner();
        if(frost&&getCallback() instanceof View){
            View view=(View)getCallback();
            Wallpaper bg=ui.host.wallpaper;
            if(bg!=null&&view.isAttachedToWindow()&&bg.sharp()){
                view.getLocationInWindow(offset);
                int save=c.save();
                c.clipPath(clip);
                c.translate(-offset[0],-offset[1]);
                bg.paint(c,true);
                c.restoreToCount(save);
            }
        }
        c.drawRoundRect(shape,r,r,fill);
        c.drawRoundRect(shape,r,r,light);
        c.drawRoundRect(shape,r,r,rim);
    }
    @Override public void getOutline(Outline outline){
        outline.setRoundRect(getBounds(),corner());
    }
    @Override public void setAlpha(int alpha){fill.setAlpha(alpha);rim.setAlpha(alpha);light.setAlpha(alpha);invalidateSelf();}
    @Override public void setColorFilter(ColorFilter f){fill.setColorFilter(f);invalidateSelf();}
    @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}

    static final class Wallpaper extends Drawable {
        private final Ui ui;
        private final Paint pen=new Paint(Paint.FILTER_BITMAP_FLAG);
        private final RectF frame=new RectF();
        private final Rect source=new Rect();
        private Shader shade,base;
        private boolean full;
        Wallpaper(Ui ui){this.ui=ui;}
        void player(boolean show){if(full!=show){full=show;invalidateSelf();}}
        boolean sharp(){
            Appearance a=ui.host.appearance;
            return full&&a.dynamic&&!ui.oled&&a.art!=null;
        }
        @Override protected void onBoundsChange(Rect b){
            if(b.isEmpty())return;
            shade=new LinearGradient(0,0,0,b.height(),
                ui.dark?new int[]{0x94060c2d,0x46080824,0x2e0a0720,0xc5070820,0xd306091b}
                       :new int[]{0xcafaf8ff,0x88f2f2ff,0x5ffde9ff,0xdcefefff,0xefe9ecff},
                new float[]{0,.16f,.4f,.64f,1},Shader.TileMode.CLAMP);
            base=new LinearGradient(0,0,b.width(),b.height(),
                ui.dark?new int[]{0xff171933,0xff443a69,0xff141527}
                       :new int[]{0xffe1e4f7,0xfff4efff,0xffc3d6ed},null,Shader.TileMode.CLAMP);
        }
        private void photo(Canvas c,Bitmap img){
            int w=getBounds().width(),h=getBounds().height();
            float scale=Math.max(w/(float)img.getWidth(),h/(float)img.getHeight());
            float halfW=img.getWidth()*scale*.5f,halfH=img.getHeight()*scale*.5f;
            frame.set(w*.5f-halfW,h*.5f-halfH,w*.5f+halfW,h*.5f+halfH);
            source.set(0,0,img.getWidth(),img.getHeight());
            pen.setShader(null);
            c.drawBitmap(img,source,frame,pen);
        }
        void paint(Canvas c,boolean frosted){
            Appearance a=ui.host.appearance;
            if(ui.oled){c.drawColor(Color.BLACK);return;}
            if(!a.dynamic||a.art==null){
                pen.setShader(base);
                c.drawRect(getBounds(),pen);
                return;
            }
            if(full&&!frosted){
                photo(c,a.art);
                pen.setShader(shade);
                c.drawRect(getBounds(),pen);
            }else{
                photo(c,a.blur!=null?a.blur:a.art);
                c.drawColor(ui.dark?0x900c0c29:0xc4f4f4ff);
            }
        }
        @Override public void draw(Canvas c){paint(c,false);}
        @Override public void setAlpha(int alpha){pen.setAlpha(alpha);invalidateSelf();}
        @Override public void setColorFilter(ColorFilter f){pen.setColorFilter(f);invalidateSelf();}
        @Override public int getOpacity(){return PixelFormat.OPAQUE;}
    }

    static Bitmap blur(Bitmap cover){
        float scale=Math.min(1f,112f/Math.max(cover.getWidth(),cover.getHeight()));
        int w=Math.max(1,Math.round(cover.getWidth()*scale));
        int h=Math.max(1,Math.round(cover.getHeight()*scale));
        Bitmap sample=Bitmap.createScaledBitmap(cover,w,h,true);
        int[] src=new int[w*h],tmp=new int[w*h];
        sample.getPixels(src,0,w,0,0,w,h);
        if(sample!=cover)sample.recycle();
        // Two separable passes approximate a soft lens. Clamp edges to avoid a dark seam.
        for(int n=0;n<2;n++){
            smooth(src,tmp,w,h,1,w);
            smooth(tmp,src,h,w,w,1);
        }
        return Bitmap.createBitmap(src,w,h,Bitmap.Config.ARGB_8888);
    }
    private static void smooth(int[] src,int[] dst,int length,int count,int dx,int dy){
        for(int y=0;y<count;y++){
            for(int x=0;x<length;x++){
                int r=0,g=0,b=0;
                for(int j=-2;j<=2;j++){
                    int pos=y*dy+Math.min(length-1,Math.max(0,x+j))*dx;
                    r+=Color.red(src[pos]);g+=Color.green(src[pos]);b+=Color.blue(src[pos]);
                }
                dst[y*dy+x*dx]=Color.rgb(r/5,g/5,b/5);
            }
        }
    }
}

package app.surco;

import android.graphics.*;
import android.text.TextPaint;
import android.text.TextUtils;
import java.util.Random;

/** The full player and the style picker use identical coordinates and artwork. */
final class DeckArt {
    private final Ui ui;
    private final Appearance style;
    private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final TextPaint type = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shadow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF area = new RectF(), deck = new RectF(0,0,470,385);
    private final Rect crop = new Rect();
    private final Path path = new Path();
    private final Bitmap base,platter,needle,details;
    private Bitmap back,record;
    private int backStyle=-1,discStyle=-1;
    private String printedTitle="";
    private CharSequence label="";
    private static final int INK=0xff17171c, PAPER=0xffede9df;
    private final SweepGradient spectrum=new SweepGradient(0,0,new int[]{
            0xffd9dae3,0xff9197a2,0xffecedf5,0xffc7daff,0xfface7ee,0xffe8facc,
            0xffffcec5,0xffefbcf6,0xffb4b4c6,0xfff6ffff,0xffa9b4c0,0xff9c9fad,
            0xffeff5ff,0xffa7cffb,0xffcef5eb,0xfffcffbb,0xffffbeb1,0xffe7b4ec,
            0xffd6e1fd,0xff9795a9,0xffc0c8d6,0xffd9dae3},null);
    private final SweepGradient shine=new SweepGradient(0,0,new int[]{
            0x14ffffff,0x01ffffff,0x3fffffff,0x07ffffff,0x02ffffff,0x0affffff,
            0x1cffffff,0x02ffffff,0x39ffffff,0x04ffffff,0x0affffff,0x14ffffff},null);
    private final Shader body=new LinearGradient(0,50,0,330,new int[]{
            0xff43434a,0xff1e1f24,0xff111216,0xff282930},null,Shader.TileMode.CLAMP);
    private final Shader paper=new LinearGradient(28,100,429,244,new int[]{
            0xfff8f2df,0xffe8e4d7,0xffd2cfc9},null,Shader.TileMode.CLAMP);
    private final Shader tape=new RadialGradient(0,0,64,new int[]{
            0xff161514,0xff5d4234,0xff251d1a,0xff493833},null,Shader.TileMode.CLAMP);
    private final Shader peg=new LinearGradient(-12,-12,10,14,new int[]{
            0xff777981,0xffeceff0,0xffa5a9b2,0xff505157},null,Shader.TileMode.CLAMP);
    private final Shader sky=new LinearGradient(0,-190,0,190,new int[]{
            0xff172347,0xff3d4787,0xffde8288,0xffffb676,0xff6d4574,0xff152b4f},
            new float[]{0,.21f,.43f,.56f,.78f,1},Shader.TileMode.CLAMP);

    DeckArt(MainActivity host){
        ui=host.ui;style=host.appearance;
        base=ui.asset("base");platter=ui.asset("platter");
        needle=ui.asset("needle");details=ui.asset("details");
        shadow.setColor(ui.dark?0xff131416:0xff989898);
        shadow.setShadowLayer(19,6,12,ui.dark?0x93000000:0x44000000);
    }
    private Paint fill(int color){
        pen.setStyle(Paint.Style.FILL);
        pen.setShader(null);pen.setColor(color);
        return pen;
    }
    private Paint shade(Shader shader){
        fill(Color.WHITE);pen.setShader(shader);return pen;
    }
    private Paint stroke(int color,float width){
        fill(color);pen.setStyle(Paint.Style.STROKE);pen.setStrokeWidth(width);
        return pen;
    }
    private Paint bitmap(){
        fill(Color.WHITE);pen.setFilterBitmap(true);return pen;
    }
    private void box(Canvas c,float l,float t,float r,float b,float radius,Paint brush){
        c.drawRoundRect(l,t,r,b,radius,radius,brush);
    }
    private void disk(Canvas c,float r,Paint color){c.drawCircle(0,0,r,color);}
    private void clipDisk(Canvas c,float r){
        path.reset();path.addCircle(0,0,r,Path.Direction.CW);
        c.clipPath(path);
    }
    private void title(Canvas c,String value,float x,float y,float size,int color){
        type.setTextSize(size);type.setTypeface(ui.bold);
        type.setColor(color);type.setTextAlign(Paint.Align.CENTER);
        c.drawText(value,x,y,type);
    }
    private void cover(Canvas c,float half){
        Bitmap img=style.art;
        if(img==null){
            c.save();c.scale(half/190f,half/190f);scene(c);c.restore();
            return;
        }
        int w=img.getWidth(),h=img.getHeight(),d=Math.min(w,h);
        crop.set((w-d)/2,(h-d)/2,(w+d)/2,(h+d)/2);
        area.set(-half,-half,half,half);
        c.drawBitmap(img,crop,area,bitmap());
    }
    // Original night landscape for the illustrated record and missing artwork.
    private void scene(Canvas c){
        c.drawRect(-190,-190,190,190,shade(sky));
        for(int i=0;i<62;i++) c.drawCircle(i*131%380-190,i*i*73%126-183,i%3==0?1.4f:.7f,fill(0xcafff7d7));
        c.drawCircle(55,-41,67,fill(0xffffd593));
        for(int i=0;i<9;i++)c.drawRect(-13,-43+i*8,124,-42+i*8+i*.33f,fill(0xffe78d80));
        ridge(c,0xff82547e,-57,38);
        ridge(c,0xff493d70,-27,51);
        ridge(c,0xff162f51,6,60);
        c.drawRect(-190,55,190,190,fill(0xff273e66));
        for(int i=0;i<24;i++){
            float y=58+i*5.8f;
            float left=11+i%7*4+i*.8f;
            c.drawRect(left,y,94-i%4*7,y+2,fill(0xdafea27e));
            c.drawRect(-180+i%5*21,y,2-i%6*11,y+2,fill(0x88496995));
            c.drawRect(122+i%4*8,y,186,y+2,fill(0xaa546b97));
        }
        path.reset();path.moveTo(-190,3);path.lineTo(-61,104);path.lineTo(27,154);
        path.lineTo(190,76);path.lineTo(190,190);path.lineTo(-190,190);path.close();
        c.drawPath(path,fill(0xff111c35));
    }
    private void ridge(Canvas c,int color,int y,int offset){
        path.reset();path.moveTo(-190,58);
        for(int i=0;i<=20;i++){
            int x=i*19-190;
            path.lineTo(x,y+(offset*i*i)%38+Math.max(0,69-Math.abs(x-50)));
        }
        path.lineTo(190,58);path.close();c.drawPath(path,fill(color));
    }
    private final Shader crystal=new SweepGradient(0,0,new int[]{
            0x1aebeeff,0x57a3eeff,0xbafffcff,0x50ffc7de,0x08ffffff,
            0x4feeeaff,0x03f7ffff,0x94ffebff,0x08ffffff,0x30fff1ff,
            0x07efffff,0x63ffe5bb,0xc5fffcff,0x45ddaaff,0x12d6daff,
            0x05ffffff,0x60d6c9ff,0x1aebeeff},
            new float[]{0,.046f,.078f,.09f,.12f,.21f,.33f,.397f,.424f,.48f,
                        .546f,.568f,.59f,.607f,.66f,.735f,.89f,1});
    private final Shader lip=new RadialGradient(0,0,190,new int[]{
            0x39ebf1ff,0x36edefff,0x0effffff,0x17ffffff,0x42eaffff,
            0x28d5dfff,0x95ffffff,0x4dddeaff,0xcceef7ff},
            new float[]{0,.235f,.32f,.79f,.91f,.95f,.976f,.987f,1},Shader.TileMode.CLAMP);
    private final Shader edge=new LinearGradient(-115,-175,95,160,new int[]{
            0xfcffffff,0x6ff6fcff,0xeeffffff,0x32d9cafa,0xdeffffff},
            new float[]{0,.32f,.54f,.83f,1},Shader.TileMode.CLAMP);
    private void liquid(Canvas c,float angle){
        // The sleeve is refracted in the bevel. The stationary light and rotating
        // label remain separate, just as they do on a real transparent record.
        if(style.dynamic&&!ui.oled&&style.blur!=null){
            c.save();clipDisk(c,190);
            area.set(-212,-225,212,199);
            Paint image=bitmap();image.setAlpha(ui.dark?110:67);
            c.drawBitmap(style.blur,null,area,image);c.restore();
        }else disk(c,190,fill(ui.dark?0x641c2149:0x44385588));
        if(style.art!=null){
            c.save();
            path.reset();path.addCircle(0,0,188,Path.Direction.CW);path.addCircle(0,0,178,Path.Direction.CCW);
            c.clipPath(path);c.rotate(182);cover(c,224);c.restore();
        }
        disk(c,190,shade(lip));
        disk(c,189,shade(crystal));
        for(int j=0;j<23;j++){
            float r=92+j*3.84f;
            disk(c,r,stroke(0x40ffffff,.73f));
            disk(c,r+1.1f,stroke(0x1d35325e,.55f));
        }
        disk(c,184,stroke(0x97ebedff,1.2f));
        disk(c,177,stroke(0x55ffffff,1.2f));
        Paint beam=shade(edge);
        beam.setStyle(Paint.Style.STROKE);beam.setStrokeWidth(2.3f);
        disk(c,189,beam);
        disk(c,99,fill(0x23e8e8ff));
        disk(c,99,stroke(0x80ffffff,2));
        disk(c,84,stroke(0xc5ffffff,1.6f));
        disk(c,80,stroke(0x6434325d,4));
        c.save();c.rotate(angle);clipDisk(c,78);cover(c,78);c.restore();
        disk(c,78,stroke(0x87ffffff,1.4f));
        disk(c,78,shade(shine));
        disk(c,16,fill(0x60f0f6ff));
        disk(c,11,fill(0xf51d1b3c));disk(c,11,stroke(0xc9f4faff,3));
    }
    void draw(Canvas c,int width,int height,float angle,float position){
        if(style.model==4){
            float scale=Math.min(width/429f,height/409f);
            if(scale<=0)return;
            c.save();c.translate(width*.5f,height*.5f);
            c.scale(scale,scale);liquid(c,angle);c.restore();return;
        }
        float scale=Math.min(width/470f,height/415f);
        if(scale<=0)return;
        c.save();c.translate((width-470*scale)/2,(height-391*scale)/2);c.scale(scale,scale);
        switch(style.model){
            case 1: cassette(c,angle,position);break;
            case 2: compactDisc(c,angle);break;
            case 3:
                c.translate(235,192);
                area.set(-189,-189,189,189);
                c.drawRoundRect(area,16,16,shadow);
                path.reset();path.addRoundRect(area,16,16,Path.Direction.CW);
                c.clipPath(path);cover(c,189);
                box(c,-189,-189,189,189,16,stroke(0x50ffffff,2));
                break;
            default: turntable(c,angle,position);
        }
        c.restore();
    }
    private void turntable(Canvas c,float angle,float position){
        c.drawRoundRect(deck,26,26,shadow);
        if(style.base==0)c.drawBitmap(base,null,deck,bitmap());
        else {
            if(back==null||backStyle!=style.base){
                backStyle=style.base;
                if(back==null)back=Bitmap.createBitmap(940,770,Bitmap.Config.ARGB_8888);
                else back.eraseColor(Color.TRANSPARENT);
                Canvas off=new Canvas(back);off.scale(2,2);
                makeBase(off,backStyle);
            }
            c.drawBitmap(back,null,deck,bitmap());
        }
        c.save();c.rotate(angle,199,192);
        c.drawBitmap(platter,null,deck,bitmap());
        c.translate(199,192);
        if(style.vinyl!=0){
            if(discStyle!=style.vinyl||record==null){
                discStyle=style.vinyl;
                if(record==null)record=Bitmap.createBitmap(640,640,Bitmap.Config.ARGB_8888);
                else record.eraseColor(Color.TRANSPARENT);
                Canvas off=new Canvas(record);off.translate(320,320);off.scale(2,2);
                makeVinyl(off,discStyle);
            }
            area.set(-160,-160,160,160);
            c.drawBitmap(record,null,area,bitmap());
        }
        if(style.label&&style.art!=null){
            c.save();clipDisk(c,52);cover(c,52);c.restore();
            disk(c,52,stroke(0x99000000,2));
        }
        c.restore();
        c.save();c.rotate(position*19,390,89);
        c.drawBitmap(needle,null,deck,bitmap());c.restore();
        c.drawBitmap(details,null,deck,bitmap());
    }
    private void makeBase(Canvas c,int model){
        boolean wood=model==2,steel=model==3,minimal=model==4;
        int[] colors=wood?new int[]{0xffd89854,0xff804127,0xffa75b31,0xff5a2c1e}:
            steel?new int[]{0xff66717b,0xffe2ebee,0xff9daab7,0xff494f5c}:
            minimal?new int[]{0xfffcf8f0,0xffe5ded1}:
            new int[]{0xff484c53,0xff27292d,0xff111317};
        box(c,0,0,470,385,26,fill(wood?0xff472215:0xff141519));
        area.set(2,2,468,380);
        path.reset();path.addRoundRect(area,24,24,Path.Direction.CW);
        c.save();c.clipPath(path);
        c.drawPaint(shade(new LinearGradient(0,0,steel?392:143,385,colors,null,Shader.TileMode.CLAMP)));
        if(wood||steel){
            Random grain=new Random(13);
            for(int i=0;i<920;i++){
                float y=grain.nextFloat()*409-12;
                float a=grain.nextFloat()*11;
                int color=grain.nextBoolean()?0x1b190701:0x19fffffa;
                if(wood){
                    path.reset();path.moveTo(0,y);
                    path.cubicTo(170,y+a,300,y-a,470,y+(i%11-5));
                    c.drawPath(path,stroke(color,.25f+grain.nextFloat()*1.2f));
                }else c.drawLine(0,y,470,y,stroke(color,.4f));
            }
        }
        c.restore();
        c.drawRoundRect(area,24,24,stroke(0x98ffffff,1.5f));
        c.drawCircle(199,192,174,fill(minimal?0xffbcb5aa:0xff101114));
        c.drawCircle(199,192,173,stroke(steel?Color.WHITE:0x60ffffff,1));
        c.drawCircle(390,89,37,fill(minimal?0xffcac4ba:0xff15161b));
        c.drawCircle(390,89,34,stroke(0x58ffffff,2));
        if(!minimal){
            screw(c,21,21);screw(c,448,21);screw(c,21,361);screw(c,448,361);
            box(c,413,161,419,256,3,fill(0xff252527));
            for(int i=0;i<17;i++)c.drawLine(423,162+i*5.8f,427+(i%4==0?4:0),162+i*5.8f,stroke(PAPER,1));
            box(c,406,203,426,216,2,fill(0xffd5d5d5));
            box(c,405,306,427,335,3,fill(INK));
            box(c,409,310,423,321,1,fill(0xff77767d));
        }
        c.save();c.translate(416,283);
        disk(c,16,fill(INK));disk(c,13,shade(peg));c.restore();
        title(c,"SURCO",406,359,11,minimal?0xff34333b:0xdaffffff);
    }
    private void makeVinyl(Canvas c,int model){
        // Leave the original label visible through the center of this layer.
        path.reset();path.addCircle(0,0,155,Path.Direction.CW);path.addCircle(0,0,54,Path.Direction.CCW);
        c.clipPath(path);
        if(model==5)scene(c);
        else if(model==4)disk(c,155,shade(new SweepGradient(0,0,new int[]{
            0xfff5544d,0xfffcaa4b,0xffffd456,0xff53c6a2,0xff45a1e3,0xff8459de,0xffd94891,0xfff5544d},null)));
        else if(model==1){
            // The pattern on the slipmat stays visible through the clear acrylic.
            disk(c,155,fill(0xff596671));
            for(int i=0;i<20;i++){
                disk(c,58+i*4.7f,stroke(0x82a6cad4,1));
                c.drawLine(0,-60,0,-150,stroke(0x5085c8ed,1.5f));
                c.rotate(18);
            }
            disk(c,155,fill(0x73ddf5ff));
            disk(c,149,stroke(0xaae7fafb,1.5f));
        }else disk(c,155,shade(new RadialGradient(-45,-49,244,
            model==2?new int[]{0xffff4342,0xffae0f21,0xff50061d}:new int[]{0xffffffff,0xffeceae3,0xffb7b6b6},null,Shader.TileMode.CLAMP)));
        for(int i=0;i<67;i++)disk(c,56+i*1.45f,stroke(i%9==0?0x49000010:0x2400000c,i%9==0?1.35f:.6f));
        disk(c,155,shade(shine));
        disk(c,154,stroke(0xaa131419,2));disk(c,152,stroke(0x66ffffff,1));
    }
    private void screw(Canvas c,float x,float y){
        c.drawCircle(x,y,5,fill(0xff17191e));
        c.drawCircle(x,y,3.5f,fill(0xffabaeb4));
        c.drawLine(x-2,y+2,x+2,y-2,stroke(INK,1.55f));
    }
    private void compactDisc(Canvas c,float angle){
        c.translate(235,192);
        disk(c,187,shadow);
        disk(c,188,fill(0xff697183));
        disk(c,186,shade(spectrum));
        disk(c,184,stroke(0xccffffff,2));
        disk(c,181,stroke(0x5a2f3044,2));
        disk(c,172,stroke(0xaaffffff,2));
        for(int i=0;i<48;i++)disk(c,62+i*2.31f,stroke(0x30ffffff,.55f));
        c.save();c.rotate(angle);
        disk(c,173,shade(shine));
        disk(c,125,stroke(0x89ffffff,1.4f));
        disk(c,116,stroke(0xc3ffffff,3));
        if(style.art!=null){
            c.save();clipDisk(c,113);cover(c,113);c.restore();
        }else{
            disk(c,113,fill(0xff272b38));
            title(c,"SURCO",0,-64,22,PAPER);
            title(c,"DIGITAL AUDIO",0,68,11,PAPER);
        }
        title(c,"S U R C O",0,-143,13,0xff424655);
        title(c,"COMPACT DISC",0,151,10,0xff424655);
        c.restore();
        disk(c,52,stroke(0xc9d0d4da,2));
        disk(c,49,shade(spectrum));
        disk(c,44,fill(0xd9d8dae1));
        disk(c,39,stroke(0xff737584,1.2f));
        disk(c,22,fill(ui.paper));
        disk(c,22,stroke(0xcc171821,3));disk(c,25,stroke(0xbbffffff,2));
    }
    private void cassette(Canvas c,float angle,float progress){
        box(c,5,46,465,338,22,shadow);
        box(c,5,46,465,338,22,shade(body));
        box(c,8,49,462,334,18,stroke(0xff60616a,1.3f));
        box(c,12,53,458,330,15,stroke(0xff101114,2));
        for(int i=0;i<19;i++){
            float x=64+i*19;
            c.drawLine(x,55,x+10,55,stroke(0xff101216,2.5f));
            c.drawLine(x,58,x+10,58,stroke(0x6c707178,1));
        }
        screw(c,24,64);screw(c,446,64);screw(c,24,319);screw(c,446,319);
        box(c,28,69,442,261,18,fill(0xff111216));
        box(c,32,73,438,257,14,shade(paper));
        box(c,45,86,81,122,6,fill(INK));
        title(c,"A",63,111,20,PAPER);
        title(c,"90",393,112,23,INK);
        if(!printedTitle.equals(style.title)){
            printedTitle=style.title;
            type.setTypeface(ui.bold);type.setTextSize(15);
            label=TextUtils.ellipsize(printedTitle,type,245,TextUtils.TruncateAt.END);
        }
        title(c,label.toString(),220,108,15,INK);
        c.drawLine(93,117,349,117,stroke(0x992d2929,1));
        c.drawRect(33,132,437,142,fill(0xffe2b239));
        c.drawRect(33,142,437,157,fill(0xffdc642e));
        c.drawRect(33,157,437,184,fill(0xffa33026));
        c.drawRect(33,184,437,201,fill(0xff322934));
        c.drawRect(33,201,437,213,fill(0xff266267));
        if(style.dynamic&&style.art!=null)c.drawRect(33,213,437,221,fill(style.accent()));
        box(c,97,126,373,221,48,fill(0xff14151b));
        box(c,102,130,368,217,43,stroke(0xff787981,2));
        box(c,179,147,291,201,5,fill(0xff8f929a));
        c.save();
        path.reset();path.addRoundRect(103,132,367,215,44,44,Path.Direction.CW);
        c.clipPath(path);
        reel(c,148,174,angle,(float)Math.sqrt(1180+(1-progress)*6150));
        reel(c,322,174,angle,(float)Math.sqrt(1180+progress*6150));
        c.restore();
        box(c,191,150,279,198,3,stroke(0x75ffffff,1));
        for(int i=0;i<=10;i++){
            float x=196+i*7.8f;
            c.drawLine(x,152,x,i%5==0?165:159,stroke(PAPER,1.3f));
        }
        title(c,"SURCO",90,243,16,INK);
        title(c,"TYPE I    /    NORMAL",311,243,11,INK);
        path.reset();path.moveTo(91,334);path.lineTo(112,271);
        path.lineTo(358,271);path.lineTo(379,334);path.close();
        c.drawPath(path,fill(0xff22232a));c.drawPath(path,stroke(0xff515258,2));
        for(int i=0;i<11;i++)c.drawLine(116,278+i*4.3f,354,278+i*4.3f,stroke(0xff15151a,1));
        screw(c,235,289);
        for(int i=0;i<2;i++){
            float x=i==0?141:329;
            c.drawCircle(x,310,12,fill(0xff07080a));
            c.drawCircle(x,310,10,stroke(0xff545661,1));
            box(c,x+(i==0?33:-48),298,x+(i==0?48:-33),313,3,fill(0xff08090a));
        }
    }
    private void reel(Canvas c,float x,float y,float angle,float r){
        c.save();c.translate(x,y);
        disk(c,r,shade(tape));disk(c,r,stroke(0xff191716,1.5f));
        for(int i=34;i<r;i+=3)disk(c,i,stroke(0x4c000000,.8f));
        c.rotate(-angle*3);
        disk(c,32,fill(PAPER));disk(c,29,stroke(0xff999797,1.4f));
        disk(c,20,fill(0xff14151b));
        for(int i=0;i<6;i++){
            box(c,-3,-21,3,-14,1,fill(PAPER));
            c.drawCircle(0,25,2.7f,fill(0xff55565b));
            c.rotate(60);
        }
        c.restore();
    }
}
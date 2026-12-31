package app.surco;

import android.graphics.*;
import android.os.SystemClock;
import android.view.*;
import android.widget.*;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

final class PlayerView extends LinearLayout {
    private final MainActivity host;
    private final Ui ui;
    private final Record deck;
    private final LyricsView lyrics;
    private final LyricIcon lyricButton;
    private final LinearLayout controls, artistRow, timeline;
    private final Wave wave;
    private final TextView title,artist,number,elapsed,total;
    private final ImageView like,play,shuffle;
    private final View shuffleDot;
    private final boolean compact, landscape;
    private final int touchSlop;
    private float startX,startY;
    private boolean canDismiss,pulling;
    private String id="";
    private long duration;
    private int dp(float n){return ui.dp(n);}
    private LayoutParams fill(){return new LayoutParams(0,-1,1f);}
    private void gap(LinearLayout box,float weight){ box.addView(new Space(host),new LayoutParams(-1,0,weight)); }
    PlayerView(MainActivity host){
        super(host);
        this.host=host;ui=host.ui;
        touchSlop=ViewConfiguration.get(host).getScaledTouchSlop();
        landscape=getResources().getConfiguration().orientation==2;
        compact=landscape||getResources().getConfiguration().screenHeightDp<720;
        int pad=host.side();
        setPadding(pad,dp(7),pad,dp(12));
        setClipChildren(false);
        setClipToPadding(false);
        setOrientation(landscape?HORIZONTAL:VERTICAL);
        setGravity(Gravity.CENTER);
        deck=new Record();
        deck.setOnClickListener(v->host.playAction("toggle"));
        deck.setOnLongClickListener(v->{deck.held=true;host.deckOptions();return true;});
        lyrics=new LyricsView(host);
        lyrics.setVisibility(GONE);
        controls=ui.column();
        controls.setGravity(Gravity.CENTER_VERTICAL);
        if(landscape){
            addView(deck,new LayoutParams(0,-1,0.95f));
            addView(lyrics,new LayoutParams(0,-1,0.95f));
            controls.setPadding(dp(19),0,0,0);
            addView(controls,new LayoutParams(0,-1,1));
        }else{
            addView(deck,new LayoutParams(-1,0,1));
            addView(lyrics,new LayoutParams(-1,0,1));
            addView(controls,new LayoutParams(-1,dp(compact?221:240)));
        }
        gap(controls,0.7f);
        LinearLayout line=ui.row();
        title=ui.title("",compact?37:43);ui.single(title);
        title.setOnClickListener(v->{if(!id.isEmpty())host.details(id);});
        like=ui.imageButton("heart","Favorita",44,29,false,()->{if(!id.isEmpty())host.send("favorite","id",id);});
        line.addView(title,fill());line.addView(like);
        controls.addView(line,-1,dp(compact?40:48));
        artistRow=ui.row();
        artist=ui.label("",12);artist.setTypeface(ui.bold);ui.single(artist);
        artist.setBackground(ui.shape(ui.ink,30,0,0));
        artist.setPadding(dp(12),dp(3),dp(12),dp(4));artist.setTextColor(ui.onInk);
        FrameLayout artistBox=new FrameLayout(host);
        artistBox.addView(artist,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER_VERTICAL));
        artistBox.setPadding(0,0,dp(6),0);artistRow.addView(artistBox,fill());
        number=ui.label("",12);number.setTypeface(ui.bold);
        number.setGravity(Gravity.CENTER_VERTICAL);
        number.setCompoundDrawablesWithIntrinsicBounds(queueIcon(),null,null,null);
        number.setCompoundDrawablePadding(dp(5));
        number.setPadding(dp(9),0,dp(2),0);
        number.setFocusable(true);
        number.setOnClickListener(v->host.go("queue"));
        artistRow.addView(number,-2,-1);
        controls.addView(artistRow,-1,dp(40));
        gap(controls,1.3f);
        timeline=ui.row();
        elapsed=ui.label("0:00",11);elapsed.setTypeface(ui.press);
        total=ui.label("0:00",11);total.setTypeface(ui.press);
        wave=new Wave();
        timeline.addView(elapsed,-2,-1);
        LayoutParams wp=fill();wp.setMargins(dp(15),0,dp(15),0);timeline.addView(wave,wp);
        timeline.addView(total,-2,-1);
        controls.addView(timeline,-1,dp(compact?40:49));
        gap(controls,1.35f);
        LinearLayout actions=ui.row();
        lyricButton=new LyricIcon();
        lyricButton.setFocusable(true);
        lyricButton.setContentDescription("Mostrar letra");
        lyricButton.setOnClickListener(v->showLyrics(!showingLyrics()));
        actions.addView(lyricButton,dp(44),dp(44));
        actions.addView(new Space(host),fill());
        actions.addView(ui.imageButton("prev","Anterior",44,27,false,()->host.playAction("prev")));
        actions.addView(new Space(host),fill());
        int size=compact?56:66;
        play=ui.imageButton("play","Reproducir",size,size*46/100,true,()->host.playAction("toggle"));
        play.setBackground(ui.shape(ui.ink,60,0,0));
        actions.addView(play);
        actions.addView(new Space(host),fill());
        actions.addView(ui.imageButton("next","Siguiente",44,27,false,()->host.playAction("next")));
        actions.addView(new Space(host),fill());
        FrameLayout random=new FrameLayout(host);
        shuffle=ui.imageButton("shuffle","Aleatorio",44,23,false,()->host.send("shuffle"));
        random.addView(shuffle,new FrameLayout.LayoutParams(dp(44),dp(44),Gravity.CENTER));
        shuffleDot=new View(host);shuffleDot.setBackground(ui.shape(ui.ink,6,0,0));
        random.addView(shuffleDot,new FrameLayout.LayoutParams(dp(5),dp(5),Gravity.CENTER_HORIZONTAL|Gravity.BOTTOM));
        actions.addView(random,dp(44),dp(45));
        controls.addView(actions,-1,dp(size));
        // Anchor the playback row to the same bottom inset in both modes.
        controls.addView(new Space(host),-1,dp(8));
        refreshStyle();
    }
    private android.graphics.drawable.Drawable queueIcon(){
        android.graphics.drawable.BitmapDrawable icon=new android.graphics.drawable.BitmapDrawable(
            getResources(),Bitmap.createScaledBitmap(ui.asset("queue"),dp(16),dp(16),true));
        icon.setTint(ui.ink);
        return icon;
    }
    void refreshStyle(){
        int accent=host.appearance.accent();
        artist.setBackground(ui.shape(accent,30,0,0));
        play.setBackground(ui.shape(accent,60,0,0));
        shuffleDot.setBackground(ui.shape(accent,6,0,0));
        like.setColorFilter(like.isSelected()?accent:ui.ink);
        wave.invalidate();deck.invalidate();lyricButton.invalidate();
    }
    void update(JSONObject s,JSONObject now){
        id=now==null?"":now.optString("id");
        boolean loading=!s.has("tracks");
        String name=loading?"Cargando…":now==null?"Sin canciones":now.optString("title");
        title.setText(name);title.setTextSize(name.length()>18?30:compact?37:43);
        artist.setText(loading?"Surco":now==null?"Añade música":now.optString("artist"));
        lyricButton.setVisibility(now==null?INVISIBLE:VISIBLE);
        if(now==null&&!loading)showLyrics(false);
        if(showingLyrics()&&now!=null)lyrics.bind(id);
        JSONArray q=s.optJSONArray("queue");
        int i=0;if(q!=null)for(int k=0;k<q.length();k++)if(id.equals(q.optString(k)))i=k+1;
        number.setText(i+" / "+(q==null?0:q.length()));
        number.setContentDescription("Abrir cola de reproducción, "+number.getText());
        boolean fav=now!=null&&now.optBoolean("favorite");
        like.setSelected(fav);
        like.setColorFilter(fav?host.appearance.accent():ui.ink);
        like.setImageBitmap(ui.asset(fav?"liked":"heart"));
        like.setContentDescription(fav?"Quitar de favoritas":"Añadir a favoritas");
        boolean playing=s.optBoolean("playing");
        play.setImageBitmap(ui.asset(playing?"pause":"play"));
        play.setContentDescription(playing?"Pausar":"Reproducir");
        deck.setContentDescription(play.getContentDescription()+". Desliza para cambiar de pista o mantén pulsado para opciones.");
        shuffleDot.setVisibility(s.optBoolean("shuffle")?VISIBLE:INVISIBLE);
        shuffle.setSelected(s.optBoolean("shuffle"));
        deck.moving=playing&&host.motion();
        wave.heights=now==null?null:now.optJSONArray("wave");
        if("seek".equals(s.optString("action")))lyrics.follow();
        time(s.optLong("position"),now==null?0:now.optLong("duration"));
    }

    boolean showingLyrics(){return lyricButton.isSelected();}
    void backFromLyrics(){
        if(!lyrics.closeTools())showLyrics(false);
    }
    void showLyrics(boolean visible){
        if(visible==showingLyrics())return;
        lyricButton.setSelected(visible);
        lyricButton.setContentDescription(visible?"Ocultar letra":"Mostrar letra");
        if(visible&&!id.isEmpty()){
            lyrics.bind(id);
            lyrics.time(Math.round(wave.fraction*duration));
        }
        // Selection is the desired state, even if a second tap reverses a fade.
        deck.animate().cancel();
        lyrics.animate().cancel();
        View outgoing=visible?deck:lyrics;
        boolean fade=isShown()&&isLaidOut()&&android.animation.ValueAnimator.areAnimatorsEnabled();
        if(fade&&outgoing.getVisibility()==VISIBLE){
            outgoing.animate().alpha(0f).setDuration(105).withEndAction(()->finishSwitch(true)).start();
        }else finishSwitch(fade);
    }
    private void finishSwitch(boolean fade){
        boolean reading=showingLyrics();
        artistRow.setVisibility(reading?GONE:VISIBLE);
        timeline.setVisibility(reading?GONE:VISIBLE);
        if(!landscape){
            LayoutParams box=(LayoutParams)controls.getLayoutParams();
            int hidden=artistRow.getLayoutParams().height+timeline.getLayoutParams().height;
            box.height=dp(compact?221:240)-(reading?hidden:0);
            controls.requestLayout();
        }
        if(isAttachedToWindow())host.readingLyrics(reading);
        View next=reading?lyrics:deck, old=reading?deck:lyrics;
        old.setVisibility(GONE);
        old.setAlpha(1f);
        if(next.getVisibility()!=VISIBLE)next.setAlpha(0f);
        next.setVisibility(VISIBLE);
        if(reading)lyrics.follow();else lyrics.clear();
        if(fade)next.animate().alpha(1f).setDuration(155).start();
        else next.setAlpha(1f);
    }
    void onLyrics(JSONObject result){lyrics.receive(result);}
    void importing(String target){lyrics.importing(target);}

    @Override public boolean onInterceptTouchEvent(MotionEvent e){
        switch(e.getActionMasked()){
            case MotionEvent.ACTION_DOWN:
                animate().cancel();
                setTranslationY(0);
                pulling=false;
                startX=e.getRawX();startY=e.getRawY();
                Rect seek=new Rect();
                wave.getDrawingRect(seek);
                offsetDescendantRectToMyCoords(wave,seek);
                boolean reading=lyrics.getVisibility()==VISIBLE&&e.getX()>=lyrics.getLeft()
                        &&e.getX()<lyrics.getRight()&&lyrics.scrollsAt(e.getY()-lyrics.getTop());
                canDismiss=!reading&&(!wave.isShown()||!seek.contains((int)e.getX(),(int)e.getY()));
                break;
            case MotionEvent.ACTION_MOVE:
                return pull(e);
            case MotionEvent.ACTION_POINTER_DOWN:
                canDismiss=false;
                break;
        }
        return false;
    }
    private boolean pull(MotionEvent e){
        if(!canDismiss)return false;
        float dy=e.getRawY()-startY,dx=Math.abs(e.getRawX()-startX);
        if(!pulling){
            if(Math.max(dx,Math.abs(dy))<touchSlop)return false;
            if(dy<dx*1.25f){canDismiss=false;return false;}
            pulling=true;
        }
        setTranslationY(Math.min(dp(92),Math.max(0,dy-touchSlop)*.4f));
        return true;
    }
    @Override public boolean onTouchEvent(MotionEvent e){
        switch(e.getActionMasked()){
            case MotionEvent.ACTION_MOVE:
                pull(e);
                break;
            case MotionEvent.ACTION_UP:
                if(pulling&&canDismiss&&e.getRawY()-startY>=dp(64)){
                    post(()->{if(isAttachedToWindow())host.go("library");});
                    return true;
                }
                // A short pull, interruption or multi-touch should settle back.
            case MotionEvent.ACTION_CANCEL:
            case MotionEvent.ACTION_POINTER_DOWN:
                canDismiss=false;
                if(pulling)animate().translationY(0).setDuration(130).start();
                pulling=false;
                break;
        }
        return true;
    }
    @Override protected void onDetachedFromWindow(){
        animate().cancel();
        setTranslationY(0);
        deck.animate().cancel();
        lyrics.animate().cancel();
        finishSwitch(false);
        super.onDetachedFromWindow();
    }

    private final class LyricIcon extends View{
        final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
        final Path bubble=new Path();
        LyricIcon(){
            super(host);
            pen.setStyle(Paint.Style.STROKE);pen.setStrokeWidth(1.5f);
            pen.setStrokeCap(Paint.Cap.ROUND);pen.setStrokeJoin(Paint.Join.ROUND);
            bubble.moveTo(3.5f,1.5f);bubble.lineTo(12.5f,1.5f);
            bubble.quadTo(14.5f,1.5f,14.5f,3.5f);bubble.lineTo(14.5f,10);
            bubble.quadTo(14.5f,12,12.5f,12);bubble.lineTo(7,12);
            bubble.lineTo(3.5f,14.5f);bubble.lineTo(3.5f,12);
            bubble.quadTo(1.5f,12,1.5f,10);bubble.lineTo(1.5f,3.5f);
            bubble.quadTo(1.5f,1.5f,3.5f,1.5f);bubble.close();
        }
        @Override protected void onDraw(Canvas c){
            c.save();
            c.translate(getWidth()/2f,getHeight()/2f);
            c.scale(getWidth()/40f,getHeight()/40f);
            pen.setStyle(showingLyrics()?Paint.Style.FILL:Paint.Style.STROKE);
            pen.setColor(ui.ink);
            c.drawCircle(0,0,15,pen);
            pen.setStyle(Paint.Style.STROKE);
            pen.setColor(showingLyrics()?ui.onInk:ui.ink);
            c.translate(-8,-8);
            c.drawPath(bubble,pen);
            c.drawLine(4.5f,5,11.5f,5,pen);c.drawLine(4.5f,8,9,8,pen);c.restore();
        }
    }
    private String fmt(long ms){return String.format(Locale.ROOT,"%d:%02d",ms/60000,(ms/1000)%60);}
    void time(long ms,long dur){
        if(wave.drag)return;
        duration=dur;
        elapsed.setText(fmt(ms));total.setText(fmt(dur));
        wave.fraction=dur>0?Math.min(1,ms/(float)dur):0;
        wave.setContentDescription("Posición "+fmt(ms)+" de "+fmt(dur));
        if(showingLyrics())lyrics.time(ms);
        wave.invalidate();deck.invalidate();
    }

    private final class Wave extends View{
        boolean drag;
        float fraction;
        JSONArray heights;
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        Wave(){
            super(host);setFocusable(true);setClickable(true);
            paint.setStrokeCap(Paint.Cap.ROUND);
        }
        @Override protected void onDraw(Canvas c){
            int n=heights!=null&&heights.length()>0?heights.length():34;
            int accent=host.appearance.accent();
            float center=getHeight()/2f,step=getWidth()/(float)n;
            paint.setStrokeWidth(Math.min(dp(3),step*.48f));
            for(int i=0;i<n;i++){
                float h=heights==null?12:heights.optInt(i,12);
                float dy=center*h*.0084f,x=(i+.5f)*step;
                paint.setColor(i<n*fraction?accent:ui.wave);
                c.drawLine(x,center-dy,x,center+dy,paint);
            }
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            if(duration<=0)return false;
            int a=e.getActionMasked();
            if(a==MotionEvent.ACTION_CANCEL){drag=false;lyrics.dragging(false);return true;}
            drag=true;
            fraction=Math.min(1,Math.max(0,e.getX()/getWidth()));
            elapsed.setText(fmt(Math.round(duration*fraction)));
            if(showingLyrics()){
                lyrics.dragging(true);
                lyrics.time(Math.round(duration*fraction));
            }
            invalidate();deck.invalidate();
            if(a==MotionEvent.ACTION_UP){
                drag=false;lyrics.dragging(false);performClick();host.send("seek","position",Math.round(duration*fraction));
            }
            return true;
        }
        @Override public boolean performClick(){super.performClick();return true;}
        @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info){
            super.onInitializeAccessibilityNodeInfo(info);
            info.setClassName(SeekBar.class.getName());
            info.setRangeInfo(AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_FLOAT,0,1,fraction));
            info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS);
        }
        @Override public boolean performAccessibilityAction(int action,android.os.Bundle bundle){
            if(action==AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS.getId()&&bundle!=null){
                host.send("seek","position",Math.round(bundle.getFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE)*duration));return true;
            }
            return super.performAccessibilityAction(action,bundle);
        }
    }
    private final class Record extends View{
        boolean moving,held;
        private float downX,downY;
        private boolean dragged,ignored;
        float angle;
        long last;
        final DeckArt renderer=new DeckArt(host);
        Record(){
            super(host);setFocusable(true);
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            int action=e.getActionMasked();
            if(action==MotionEvent.ACTION_DOWN){
                animate().cancel();
                setTranslationX(0);
                downX=e.getRawX();downY=e.getRawY();
                held=dragged=ignored=false;
            }
            float dx=e.getRawX()-downX,dy=e.getRawY()-downY;
            if(action==MotionEvent.ACTION_POINTER_DOWN)ignored=true;
            if(action==MotionEvent.ACTION_MOVE&&!held&&!ignored&&!dragged&&
                    Math.max(Math.abs(dx),Math.abs(dy))>touchSlop){
                if(Math.abs(dx)>Math.abs(dy)*1.2f)dragged=true;else ignored=true;
            }
            if(ignored||dragged||held){
                cancelLongPress();setPressed(false);
                if(action==MotionEvent.ACTION_MOVE&&dragged&&!ignored)
                    setTranslationX(Math.max(-dp(44),Math.min(dp(44),dx*.28f)));
                if(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL){
                    MotionEvent stop=MotionEvent.obtain(e);
                    stop.setAction(MotionEvent.ACTION_CANCEL);
                    super.onTouchEvent(stop);stop.recycle();
                    if(action==MotionEvent.ACTION_UP&&dragged&&!held&&!ignored&&
                            Math.abs(dx)>Math.max(dp(48),getWidth()*.16f)&&Math.abs(dx)>Math.abs(dy)){
                        host.swipeTrack(dx<0);
                        setTranslationX(dx<0?dp(32):-dp(32));
                    }
                    animate().translationX(0).setDuration(155).start();
                }
                return true;
            }
            return super.onTouchEvent(e);
        }
        @Override public boolean performClick(){return super.performClick();}
        @Override protected void onVisibilityChanged(View view,int visibility){
            super.onVisibilityChanged(view,visibility);last=0;
        }
        @Override protected void onDraw(Canvas c){
            long now=SystemClock.uptimeMillis();
            if(moving){
                if(last!=0)angle=(angle+(now-last)*.06f)%360;
                last=now;
            }else last=0;
            renderer.draw(c,getWidth(),getHeight(),angle,wave.fraction);
            if(moving&&host.appearance.model!=3&&isShown())postInvalidateDelayed(32);
        }
    }
}

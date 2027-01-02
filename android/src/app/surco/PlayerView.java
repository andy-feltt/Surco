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
    private final LinearLayout controls, artistRow, actions, dock, upNext;
    private final FrameLayout timeline;
    private final Wave wave;
    private final TextView title,artist,nextTitle,nextCaption,elapsed,total,repeatOne;
    private final ImageView like,play,shuffle,repeat,nextCover;
    private final View shuffleDot,repeatDot,queue;
    private final int controlHeight;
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
        int pad=Math.min(dp(25),host.side()+dp(5));
        setPadding(pad,0,pad,dp(landscape?5:12));
        controlHeight=dp(compact?255:308);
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
            controls.setPadding(dp(10),0,0,0);
            addView(controls,new LayoutParams(0,-1,1));
        }else{
            addView(deck,new LayoutParams(-1,0,1));
            addView(lyrics,new LayoutParams(-1,0,1));
            addView(controls,new LayoutParams(-1,controlHeight));
        }
        LinearLayout line=ui.row();
        title=ui.title("",compact?37:47);
        title.setTypeface(ui.medium);title.setLetterSpacing(-.055f);
        fit(title,20,compact?37:47);
        title.setOnClickListener(v->{if(!id.isEmpty())host.details(id);});
        like=ui.imageButton("heart","Favorita",44,23,false,()->{if(!id.isEmpty())host.send("favorite","id",id);});
        like.setBackground(ui.lens(24));
        line.addView(title,fill());line.addView(like);
        controls.addView(line,-1,dp(compact?44:55));
        artistRow=ui.row();
        artist=ui.label("",compact?17:19);artist.setTypeface(ui.medium);ui.single(artist);
        artist.setLetterSpacing(-.02f);artist.setTextColor(ui.muted);
        artistRow.addView(artist,fill());
        controls.addView(artistRow,-1,dp(compact?22:26));

        gap(controls,.8f);
        timeline=new FrameLayout(host);
        wave=new Wave();
        timeline.addView(wave,-1,-1);
        elapsed=ui.label("0:00",12);total=ui.label("0:00",12);
        for(TextView timer:new TextView[]{elapsed,total}){
            timer.setTypeface(ui.bold);timer.setTextColor(ui.muted);
            timer.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            timeline.addView(timer,new FrameLayout.LayoutParams(-2,-2,
                Gravity.BOTTOM|(timer==elapsed?Gravity.START:Gravity.END)));
        }
        controls.addView(timeline,-1,dp(compact?48:55));
        gap(controls,1.3f);
        actions=ui.row();
        actions.setBackground(ui.lens(48));
        actions.setPadding(dp(6),0,dp(6),0);
        shuffle=ui.imageButton("shuffle","Aleatorio",44,21,false,()->host.send("shuffle"));
        shuffleDot=new View(host);shuffleDot.setBackground(ui.shape(ui.ink,6,0,0));
        actions.addView(mode(shuffle,shuffleDot),dp(44),dp(44));
        actions.addView(new Space(host),fill());
        actions.addView(ui.imageButton("prev","Anterior",44,24,false,()->host.playAction("prev")));
        actions.addView(new Space(host),fill());
        int size=compact?54:66;
        play=ui.imageButton("play","Reproducir",size,size*42/100,true,()->host.playAction("toggle"));
        play.setBackground(ui.shape(ui.ink,60,0,0));
        actions.addView(play);
        actions.addView(new Space(host),fill());
        actions.addView(ui.imageButton("next","Siguiente",44,24,false,()->host.playAction("next")));
        actions.addView(new Space(host),fill());
        repeat=ui.imageButton("repeat","Activar repetición",44,21,false,()->host.send("repeat"));
        repeatDot=new View(host);repeatDot.setBackground(ui.shape(ui.ink,6,0,0));
        FrameLayout loop=mode(repeat,repeatDot);
        repeatOne=ui.label("1",9);repeatOne.setGravity(Gravity.CENTER);
        repeatOne.setTypeface(ui.press);repeatOne.setBackground(ui.shape(ui.ink,12,0,0));repeatOne.setTextColor(ui.onInk);
        loop.addView(repeatOne,new FrameLayout.LayoutParams(dp(14),dp(14),Gravity.TOP|Gravity.END));
        actions.addView(loop,dp(44),dp(44));
        controls.addView(actions,-1,dp(size+14));

        gap(controls,1.2f);
        dock=ui.row();dock.setGravity(Gravity.CENTER);
        int button=compact?48:56, thumb=button-16;
        lyricButton=new LyricIcon();
        lyricButton.setBackground(ui.lens(36));
        lyricButton.setFocusable(true);
        lyricButton.setContentDescription("Mostrar letra");
        lyricButton.setOnClickListener(v->showLyrics(!showingLyrics()));
        dock.addView(lyricButton,dp(button),dp(button));
        upNext=ui.row();
        upNext.setBackground(ui.lens(40));
        upNext.setPadding(dp(8),0,dp(12),0);
        upNext.setOnClickListener(v->host.playAction("next"));
        nextCover=new ImageView(host);
        upNext.addView(nextCover,dp(thumb),dp(thumb));
        LinearLayout names=ui.column();names.setGravity(Gravity.CENTER_VERTICAL);
        names.setPadding(dp(8),0,0,0);
        nextCaption=ui.label("A continuación",11);nextCaption.setTextColor(ui.muted);
        nextTitle=ui.title("",14);nextTitle.setLetterSpacing(-.02f);
        fit(nextCaption,9,11);ui.single(nextTitle);
        names.addView(nextCaption,-1,dp(15));names.addView(nextTitle,-1,-2);
        upNext.addView(names,fill());
        LayoutParams following=new LayoutParams(0,dp(button),1);
        following.setMargins(dp(10),0,dp(10),0);
        dock.addView(upNext,following);
        queue=ui.imageButton("queue","Cola",button,23,false,()->host.go("queue"));
        queue.setBackground(ui.lens(36));dock.addView(queue);
        int available=getResources().getConfiguration().screenWidthDp;
        controls.addView(dock,landscape||available<364?-1:dp(294),dp(button));
        controls.setGravity(Gravity.CENTER);
        refreshStyle();
    }
    private void fit(TextView v,int min,int max){
        ui.single(v);v.setHorizontallyScrolling(false);
        v.setAutoSizeTextTypeUniformWithConfiguration(min,max,1,android.util.TypedValue.COMPLEX_UNIT_SP);
    }
    private FrameLayout mode(ImageView button,View dot){
        FrameLayout group=new FrameLayout(host);
        group.addView(button,new FrameLayout.LayoutParams(dp(44),dp(44),Gravity.CENTER));
        group.addView(dot,new FrameLayout.LayoutParams(dp(5),dp(5),Gravity.CENTER_HORIZONTAL|Gravity.BOTTOM));
        return group;
    }
    void refreshStyle(){
        int accent=host.appearance.accent();
        shuffleDot.setBackground(ui.shape(accent,6,0,0));
        repeatDot.setBackground(ui.shape(accent,6,0,0));
        like.setColorFilter(like.isSelected()?ui.favorite:ui.ink);
        wave.invalidate();deck.invalidate();lyricButton.invalidate();
        for(View v:new View[]{like,actions,upNext,queue})v.invalidate();
    }
    void update(JSONObject s,JSONObject now){
        id=now==null?"":now.optString("id");
        boolean loading=!s.has("tracks");
        String name=loading?"Cargando…":now==null?"Sin canciones":now.optString("title");
        title.setText(name);
        artist.setText(loading?"Surco":now==null?"Añade música":now.optString("artist"));
        lyricButton.setVisibility(now==null?INVISIBLE:VISIBLE);
        if(now==null&&!loading)showLyrics(false);
        if(showingLyrics()&&now!=null)lyrics.bind(id);
        JSONArray q=s.optJSONArray("queue");
        int i=0;if(q!=null)for(int k=0;k<q.length();k++)if(id.equals(q.optString(k)))i=k+1;
        int count=q==null?0:q.length(),mode=s.optInt("repeat",0);
        queue.setContentDescription("Abrir cola de reproducción, "+i+" / "+count);
        boolean stoppedAtEnd=mode==0&&i==count;
        JSONObject next=count==0?null:host.find(q.optString(mode==2?Math.max(0,i-1):i%count));
        boolean again=next!=null&&mode==2;
        boolean manual=stoppedAtEnd||again;
        nextCaption.setText(again?"En repetición":stoppedAtEnd?"Reiniciar cola":"A continuación");
        nextTitle.setText(next!=null?next.optString("title"):"Añadir música");
        upNext.setContentDescription((manual?"Reiniciar ":"Siguiente ")+nextTitle.getText());
        upNext.setOnClickListener(v->{if(again)host.send("seek","position",0);else host.playAction("next");});
        ui.art(nextCover,next);
        repeat.setSelected(mode!=0);
        repeatDot.setVisibility(mode==0?INVISIBLE:VISIBLE);
        repeatOne.setVisibility(mode==2?VISIBLE:GONE);
        repeat.setContentDescription(mode==0?"Repetición desactivada":mode==1?"Repetir cola":"Repetir canción");
        boolean fav=now!=null&&now.optBoolean("favorite");
        like.setSelected(fav);
        like.setColorFilter(fav?ui.favorite:ui.ink);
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
        dock.setVisibility(reading?GONE:VISIBLE);
        actions.setBackground(reading?null:ui.lens(48));
        actions.setPadding(dp(6),0,dp(6),0);
        if(!landscape){
            LayoutParams box=(LayoutParams)controls.getLayoutParams();
            box.height=reading?dp(compact?124:153):controlHeight;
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
            c.scale(getWidth()/38f,getHeight()/38f);
            pen.setStyle(Paint.Style.STROKE);
            pen.setColor(ui.ink);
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
            int count=heights==null||heights.length()==0?34:heights.length();
            float step=getWidth()/(float)count;
            float stroke=Math.min(dp(5),step*.42f);
            float center=(getHeight()-Math.max(elapsed.getHeight(),total.getHeight()))*.5f;
            float peak=Math.max(0,center-stroke*.5f-dp(2));
            paint.setStrokeWidth(stroke);
            for(int i=0;i<count;i++){
                int level=heights==null?12:heights.optInt(i,12);
                float half=peak*Math.min(100,Math.max(0,level))*.01f;
                float x=(i+.5f)*step;
                paint.setColor(i<count*fraction?ui.ink:ui.wave);
                c.drawLine(x,center-half,x,center+half,paint);
            }
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            if(duration<=0)return false;
            int a=e.getActionMasked();
            if(a==MotionEvent.ACTION_CANCEL){drag=false;lyrics.dragging(false);return true;}
            drag=true;
            fraction=Math.min(1,Math.max(0,e.getX()/Math.max(1,getWidth())));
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

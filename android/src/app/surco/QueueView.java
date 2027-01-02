package app.surco;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.*;
import android.widget.*;
import java.util.ArrayList;
import java.util.HashMap;
import org.json.JSONArray;
import org.json.JSONObject;

/** A temporary visual drag order. Only a completed gesture edits the Rust queue. */
final class QueueView extends LinearLayout {
    private final MainActivity host;
    private final Ui ui;
    private final TextView hint;
    private final SongList list;
    private final ArrayList<String> ids=new ArrayList<>();
    private final HashMap<String,JSONObject> tracks=new HashMap<>();
    private final Rows rows=new Rows();
    private String current="";
    private int dp(float size){return ui.dp(size);}

    QueueView(MainActivity host){
        super(host);
        this.host=host;ui=host.ui;
        setOrientation(VERTICAL);
        setPadding(host.side(),0,host.side(),0);
        LinearLayout header=ui.row();
        header.addView(ui.title("Cola",31),new LayoutParams(0,-2,1));
        header.addView(ui.icon("close","Volver al reproductor",()->host.go("player")));
        addView(header,-1,dp(54));
        hint=ui.label("",12);
        hint.setTextColor(ui.muted);
        hint.setPadding(0,dp(4),0,dp(14));
        addView(hint,-1,-2);
        list=new SongList();
        list.setAdapter(rows);
        list.setDivider(null);
        list.setVerticalScrollBarEnabled(false);
        addView(list,new LayoutParams(-1,0,1));
    }
    void update(JSONObject state){
        String previous=current;
        current=state.optString("current","");
        if(list.mode!=0)list.finish(false);
        tracks.clear();ids.clear();
        JSONArray all=state.optJSONArray("tracks"),queue=state.optJSONArray("queue");
        if(all!=null)for(int i=0;i<all.length();i++){
            JSONObject t=all.optJSONObject(i);
            if(t!=null)tracks.put(t.optString("id"),t);
        }
        if(queue!=null)for(int i=0;i<queue.length();i++){
            String key=queue.optString(i);
            if(tracks.containsKey(key))ids.add(key);
        }
        hint.setText(ids.isEmpty()?"Aún no hay canciones en la cola.":
            "Arrastra el asa para ordenar. Desliza una canción para quitarla de la cola.");
        rows.notifyDataSetChanged();
        if(!previous.equals(current))list.setSelection(Math.max(0,ids.indexOf(current)-1));
    }
    private void options(String id){
        int at=ids.indexOf(id);
        if(at<0)return;
        ArrayList<String> commands=new ArrayList<>();
        if(at>0)commands.add("Subir");
        if(at+1<ids.size())commands.add("Bajar");
        if(!current.equals(id))commands.add("Quitar de la cola");
        if(commands.isEmpty()){host.toast("Esta es la única pista de la cola.");return;}
        ui.dialog().setTitle(tracks.get(id).optString("title"))
            .setItems(commands.toArray(new String[0]),(dialog,i)->{
                int from=ids.indexOf(id);
                if(from<0)return;
                if(commands.get(i).equals("Quitar de la cola"))host.send("queue_remove","id",id);
                else host.send("queue_move","id",id,"to",from+(commands.get(i).equals("Subir")?-1:1));
            }).setNegativeButton("Cancelar",null).show();
    }
    private final class Rows extends BaseAdapter {
        @Override public int getCount(){return ids.size();}
        @Override public String getItem(int index){return ids.get(index);}
        @Override public long getItemId(int index){return index;}
        @Override public View getView(int index,View view,ViewGroup parent){
            Row row=view==null?new Row():(Row)view.getTag();
            row.bind(index);
            return row.box;
        }
    }
    private final class Row {
        final FrameLayout box=new FrameLayout(host);
        final LinearLayout content=ui.row();
        final TextView title=ui.title("",16),artist=ui.label("",13),time=ui.label("",12);
        final ImageView cover=new ImageView(host);
        final View handle=new View(host){
            final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas c){
                pen.setColor(ui.muted);
                pen.setStrokeWidth(dp(2));
                pen.setStrokeCap(Paint.Cap.ROUND);
                float y=getHeight()*.5f;
                for(int i=-1;i<=1;i++)c.drawLine(getWidth()*.5f-dp(9),y+i*dp(5),getWidth()*.5f+dp(9),y+i*dp(5),pen);
            }
        };
        String id;
        Row(){
            box.setTag(this);
            box.setLayoutParams(new AbsListView.LayoutParams(-1,dp(65)));
            box.addView(content,-1,-1);
            content.setPadding(dp(8),0,0,0);
            content.addView(cover,dp(45),dp(45));
            LinearLayout labels=ui.column();
            labels.setPadding(dp(10),0,dp(4),0);
            ui.single(title);ui.single(artist);
            artist.setTextColor(ui.muted);
            labels.addView(title,-1,-2);
            labels.addView(artist,-1,-2);
            content.addView(labels,new LayoutParams(0,-2,1));
            time.setTextColor(ui.muted);content.addView(time,-2,-2);
            content.addView(handle,dp(48),-1);
            handle.setFocusable(true);
            handle.setOnClickListener(v->options(id));
            content.setFocusable(true);
            content.setOnClickListener(v->{
                if(!id.equals(current))host.send("select","id",id,"keep_queue",true);
                host.go("player");
            });
        }
        void bind(int index){
            id=ids.get(index);
            JSONObject song=tracks.get(id);
            boolean active=current.equals(id);
            title.setText(song.optString("title"));
            artist.setText(song.optString("artist"));
            long seconds=song.optLong("duration")/1000L;
            time.setText(String.format(java.util.Locale.ROOT,"%d:%02d",seconds/60,seconds%60));
            ui.art(cover,song);
            handle.setContentDescription("Mover u omitir "+title.getText());
            content.setContentDescription((active?"Pista actual, ":"")+(index+1)+". "+title.getText()+", "+artist.getText());
            content.setBackground(active?ui.glass(36):null);
            box.setAlpha(list.mode==SongList.MOVE&&index==list.target?0:1);
            content.setTranslationX(0);
        }
    }
    private final class SongList extends ListView {
        static final int MOVE=1,SWIPE=2;
        int mode,origin,target;
        float downX,downY,y,anchor,shift;
        final int slop=ViewConfiguration.get(host).getScaledTouchSlop();
        final Paint marker=new Paint(Paint.ANTI_ALIAS_FLAG);
        final RectF rect=new RectF();
        String activeId;
        Bitmap ghost;
        Row touched;
        boolean handle;
        SongList(){super(host);}
        private final Runnable edgeScroll=new Runnable(){
            @Override public void run(){
                if(mode!=MOVE)return;
                int edge=dp(45);
                float amount=y<edge?(y-edge)/edge:y>getHeight()-edge?(y-getHeight()+edge)/edge:0;
                if(amount!=0){
                    scrollListBy((int)(Math.max(-1,Math.min(1,amount))*dp(9)));
                    moveToFinger();
                }
                postOnAnimation(this);
            }
        };
        private void moveToFinger(){
            int index=pointToPosition(getWidth()/2,Math.max(0,Math.min((int)y,getHeight()-1)));
            if(index<0)index=y<0?0:ids.size()-1;
            if(index!=target&&index>=0&&index<ids.size()){
                ids.add(index,ids.remove(target));
                target=index;
                rows.notifyDataSetChanged();
            }
            invalidate();
        }
        @Override public boolean dispatchTouchEvent(MotionEvent e){
            int action=e.getActionMasked();
            if(action==MotionEvent.ACTION_DOWN){
                downX=e.getX();downY=e.getY();
                origin=pointToPosition((int)downX,(int)downY);
                touched=null;
                View row=getChildAt(origin-getFirstVisiblePosition());
                if(row!=null){
                    touched=(Row)row.getTag();
                    activeId=touched.id;
                    handle=downX>=getWidth()-dp(48);
                    anchor=downY-row.getTop();
                }
            }else if(action==MotionEvent.ACTION_CANCEL||action==MotionEvent.ACTION_POINTER_DOWN){
                if(mode!=0){finish(false);return true;}
                touched=null;
            }else if(action==MotionEvent.ACTION_MOVE&&touched!=null){
                float dx=e.getX()-downX,dy=e.getY()-downY;
                if(mode==0&&Math.max(Math.abs(dx),Math.abs(dy))>slop){
                    if(!touched.id.equals(activeId)||origin>=ids.size()||!ids.get(origin).equals(activeId)){
                        touched=null;return super.dispatchTouchEvent(e);
                    }
                    if(handle&&Math.abs(dy)>=Math.abs(dx))mode=MOVE;
                    else if(Math.abs(dx)>Math.abs(dy)*1.2f)mode=SWIPE;
                    else {touched=null;return super.dispatchTouchEvent(e);}
                    MotionEvent stop=MotionEvent.obtain(e);
                    stop.setAction(MotionEvent.ACTION_CANCEL);
                    super.dispatchTouchEvent(stop);stop.recycle();
                    getParent().requestDisallowInterceptTouchEvent(true);
                    if(mode==MOVE){
                        target=origin;
                        View row=touched.box;
                        ghost=Bitmap.createBitmap(row.getWidth(),row.getHeight(),Bitmap.Config.ARGB_8888);
                        row.draw(new Canvas(ghost));
                        row.setAlpha(0);
                        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                        postOnAnimation(edgeScroll);
                    }
                }
                if(mode==MOVE){y=e.getY();moveToFinger();return true;}
                if(mode==SWIPE){
                    shift=activeId.equals(current)?dx*.14f:dx;
                    touched.content.setTranslationX(shift);
                    invalidate();return true;
                }
            }else if(action==MotionEvent.ACTION_UP){
                if(mode!=0){finish(true);return true;}
                touched=null;
            }
            return super.dispatchTouchEvent(e);
        }
        void finish(boolean apply){
            removeCallbacks(edgeScroll);
            if(mode==MOVE){
                if(apply&&origin!=target)host.send("queue_move","id",activeId,"to",target);
                else if(!apply&&target!=origin)ids.add(origin,ids.remove(target));
                ghost=null;
                touched.box.setAlpha(1);
            }else if(mode==SWIPE){
                touched.content.setTranslationX(0);
                if(apply&&Math.abs(shift)>=Math.min(dp(88),getWidth()*.32f)&&!activeId.equals(current)){
                    host.send("queue_remove","id",activeId);
                    host.toast("Se quitó de la cola");
                }
            }
            mode=0;touched=null;shift=0;
            rows.notifyDataSetChanged();
            invalidate();
        }
        @Override protected void onDetachedFromWindow(){
            if(mode!=0)finish(false);
            super.onDetachedFromWindow();
        }
        @Override protected void dispatchDraw(Canvas c){
            if(mode==SWIPE&&!activeId.equals(current)&&shift!=0){
                float top=touched.box.getTop(),bottom=touched.box.getBottom();
                float left=shift>0?0:getWidth()-Math.abs(shift);
                float right=shift>0?shift:getWidth();
                marker.setColor(ui.dark?0xff72252c:0xffa4333f);
                rect.set(left,top+dp(2),right,bottom-dp(2));
                c.drawRoundRect(rect,dp(9),dp(9),marker);
                if(Math.abs(shift)>dp(64)){
                    marker.setColor(0xffffffff);marker.setTypeface(ui.bold);
                    marker.setTextSize(dp(12));marker.setTextAlign(Paint.Align.CENTER);
                    c.drawText("Quitar",(left+right)*.5f,(top+bottom)*.5f+dp(4),marker);
                }
            }
            super.dispatchDraw(c);
            if(mode==MOVE&&ghost!=null){
                float top=Math.max(0,Math.min(getHeight()-ghost.getHeight(),y-anchor));
                rect.set(0,top,getWidth(),top+ghost.getHeight());
                marker.setColor(ui.dark?0xff2e3037:0xfffafafa);
                c.drawRoundRect(rect,dp(12),dp(12),marker);
                c.drawBitmap(ghost,0,top,null);
                marker.setStyle(Paint.Style.STROKE);marker.setStrokeWidth(dp(2));
                marker.setColor(host.appearance.accent());
                c.drawRoundRect(rect,dp(12),dp(12),marker);
                marker.setStyle(Paint.Style.FILL);
            }
        }
    }
}
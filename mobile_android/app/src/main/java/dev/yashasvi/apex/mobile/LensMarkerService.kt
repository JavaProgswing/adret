package dev.yashasvi.apex.mobile

import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.graphics.*
import android.hardware.input.InputManager
import android.os.*
import android.provider.Settings
import android.view.*
import kotlin.math.roundToInt

/** Local USB companion. Only positions and short answers arrive. */
class LensMarkerService : Service() {
    companion object {
        private const val CHANNEL = "practice_markers"
        private const val ID = 8307
        const val ACTION = "dev.yashasvi.apex.mobile.LENS_MARKS"
        @Volatile var running = false
            private set
    }
    private val handler = Handler(Looper.getMainLooper())
    private val windows = mutableListOf<View>()
    private var indicator: View? = null
    private val releaseScreen = Runnable {
        indicator?.let { runCatching { wm.removeViewImmediate(it) } }
        indicator = null
    }
    // A visible USB status dot holds the display only while desktop heartbeats
    // arrive. Never wake a sleeping device or change the system timeout.
    private fun renewScreen() {
        handler.removeCallbacks(releaseScreen)
        if (getSystemService(KeyguardManager::class.java).isKeyguardLocked ||
            !getSystemService(PowerManager::class.java).isInteractive) {
            clear()
            releaseScreen.run()
            return
        }
        if (indicator == null) {
            val side = (4 * resources.displayMetrics.density).roundToInt()
            val dot = View(this).apply {
                background = android.graphics.drawable.GradientDrawable().apply {
                    shape = android.graphics.drawable.GradientDrawable.OVAL
                    setColor(Color.rgb(40,175,144))
                }
            }
            val lp = WindowManager.LayoutParams(side,side,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, PixelFormat.TRANSLUCENT).apply {
                    gravity = Gravity.TOP or Gravity.RIGHT
                    alpha = .6f
                    x = side
                    y = side
                }
            if (runCatching { wm.addView(dot,lp) }.isSuccess) indicator = dot
        }
        handler.postDelayed(releaseScreen,15000)
    }
    private val expire = Runnable { clear() }
    private val disconnect = Runnable { stopSelf() }
    private lateinit var wm: WindowManager
    private var previous = ""
    private var registered = false
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != ACTION) return
            val payload = intent.getStringExtra("rows") ?: return
            if (payload.length !in 1..140 || !Settings.canDrawOverlays(context)) return
            if (payload == "stop") {
                clear()
                stopSelf()
                return
            }
            if (!payload.matches(Regex("[pl](_[0-9]{1,4}){0,10}")) &&
                !payload.matches(Regex("[pl]_n_[0-9]{1,3}_-?[0-9]{1,9}([.][0-9]{1,4})?")) &&
                !payload.matches(Regex("[pl]_t_[0-9]{1,3}_([0-9a-f]{2}){1,60}"))) return
            renewScreen()
            handler.removeCallbacks(disconnect)
            handler.postDelayed(disconnect, 45000)
            handler.removeCallbacks(expire)
            handler.postDelayed(expire, 6000)
            if (previous != payload) {
                clear()
                val keyguard = getSystemService(KeyguardManager::class.java)
                if (!keyguard.isKeyguardLocked && getSystemService(PowerManager::class.java).isInteractive) {
                    if (runCatching { showRows(payload) }.isFailure) clear()
                    else previous = payload
                }
            }
            if (isOrderedBroadcast) resultCode = 43
        }
    }

    override fun onCreate() {
        super.onCreate()
        wm = getSystemService(WindowManager::class.java)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL,"Answer Lens",NotificationManager.IMPORTANCE_LOW))
        val stop = PendingIntent.getService(this,ID,Intent(this,javaClass).setAction("stop"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = Notification.Builder(this,CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_apex).setColor(Alerts.BLUE)
            .setContentTitle("Answer Lens")
            .setContentText("Marking answers over USB. The screen stays on.")
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, "Stop",stop).build())
            .build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(ID,notification)
        if (!Settings.canDrawOverlays(this)) { stopSelf(); return }
        // ADB shell holds DUMP. Ordinary apps cannot send overlay instructions.
        val filter = IntentFilter(ACTION)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(receiver,filter,"android.permission.DUMP",handler,RECEIVER_EXPORTED)
        else registerReceiver(receiver,filter,"android.permission.DUMP",handler)
        registered = true
        running = true
        handler.postDelayed(disconnect,90000)
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action=="stop") stopSelf()
        return START_NOT_STICKY
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onConfigurationChanged(config: android.content.res.Configuration) {
        super.onConfigurationChanged(config)
        clear()
    }
    override fun onDestroy() {
        running = false
        handler.removeCallbacksAndMessages(null)
        releaseScreen.run()
        if (registered) unregisterReceiver(receiver)
        clear()
        super.onDestroy()
    }
    private fun clear() {
        windows.forEach { runCatching { wm.removeViewImmediate(it) } }
        windows.clear()
        previous = ""
    }

    @Suppress("DEPRECATION")
    private fun showRows(payload: String) {
        val bounds = if (Build.VERSION.SDK_INT >= 30) wm.currentWindowMetrics.bounds
        else Point().also { wm.defaultDisplay.getRealSize(it) }.let { Rect(0,0,it.x,it.y) }
        if ((payload.first()=='p') != (bounds.height() >= bounds.width())) return
        val density = resources.displayMetrics.density
        val side = (14*density).roundToInt().coerceAtMost(bounds.width()/24)
        val opacity = if (Build.VERSION.SDK_INT >= 31)
            minOf(.72f,getSystemService(InputManager::class.java).maximumObscuringOpacityForTouch)
        else .72f
        val written = payload.startsWith("p_t_") || payload.startsWith("l_t_")
        if (written || payload.startsWith("p_n_") || payload.startsWith("l_n_")) {
            val parts = payload.split('_')
            val yPermille = parts[2].toInt()
            if (yPermille !in 40..960) return
            val badge = android.widget.TextView(this).apply {
                text = if (written) String(parts[3].chunked(2).map { it.toInt(16).toByte() }.toByteArray(), Charsets.UTF_8)
                    .filter { !it.isISOControl() } else parts[3]
                setTextColor(Color.WHITE)
                setTypeface(Typeface.DEFAULT_BOLD)
                textSize = if (written && parts[3].length > 24) 15f else 20f
                gravity = Gravity.CENTER
                val pad = (10*density).roundToInt()
                setPadding(pad,pad/2,pad,pad/2)
                background = android.graphics.drawable.GradientDrawable().apply {
                    setColor(Color.rgb(7,78,65))
                    cornerRadius = 12*density
                    setStroke(density.roundToInt(), Color.rgb(82,219,186))
                }
                setSingleLine()
            }
            badge.measure(View.MeasureSpec.makeMeasureSpec(bounds.width()*2/3,View.MeasureSpec.AT_MOST),
                View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED))
            val params = WindowManager.LayoutParams(badge.measuredWidth,badge.measuredHeight,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_SECURE,
                PixelFormat.TRANSLUCENT).apply {
                    gravity = Gravity.TOP or Gravity.RIGHT
                    alpha = opacity
                    x = (12*density).roundToInt()
                    y = (bounds.height()*yPermille/1000 - badge.measuredHeight/2).coerceAtLeast(0)
                    if (Build.VERSION.SDK_INT >= 30) {
                        setFitInsetsTypes(0)
                        layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    }
                }
            wm.addView(badge,params)
            windows.add(badge)
            return
        }
        var bottom = 0
        for (v in payload.split('_').drop(1).map { it.toInt() }.sorted()) {
            if (v !in 40..960) continue
            val top = (bounds.height()*v/1000f).roundToInt()-side/2
            if (top <= bottom) continue
            bottom = top+side
            val mark = object : View(this) {
                val paint = Paint(Paint.ANTI_ALIAS_FLAG)
                override fun onDraw(canvas: Canvas) {
                    paint.color = Color.rgb(12,107,79)
                    canvas.drawCircle(width*.5f,height*.5f,width*.5f,paint)
                    paint.color = Color.WHITE
                    paint.strokeWidth = width*.1f
                    paint.strokeCap = Paint.Cap.ROUND
                    canvas.drawLine(width*.23f,height*.5f,width*.43f,height*.68f,paint)
                    canvas.drawLine(width*.43f,height*.68f,width*.76f,height*.32f,paint)
                }
            }
            val lp = WindowManager.LayoutParams(side,side,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_SECURE,
                PixelFormat.TRANSLUCENT).apply {
                    gravity=Gravity.TOP or Gravity.RIGHT
                    alpha=opacity
                    y=top
                    if (Build.VERSION.SDK_INT >= 30) {
                        setFitInsetsTypes(0)
                        layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    }
                }
            wm.addView(mark,lp)
            windows.add(mark)
        }
    }
}

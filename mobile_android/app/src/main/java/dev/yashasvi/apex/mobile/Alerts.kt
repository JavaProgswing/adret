package dev.yashasvi.apex.mobile

import android.app.Notification
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader

/** One look for every notification: Apex blue and a picture of what it is about. */
object Alerts {
    const val BLUE = 0xFF2F62D9.toInt()
    const val AMBER = 0xFFD9932F.toInt()

    fun dress(context: Context, builder: Notification.Builder, picture: Int, hue: Float, color: Int = BLUE): Notification.Builder =
        builder.setColor(color).setLargeIcon(tile(context, picture, hue))

    /** The brand marks keep their own colours on white. */
    fun brand(context: Context, picture: Int): Bitmap = draw(context, picture, null)

    private fun tile(context: Context, picture: Int, hue: Float) = draw(context, picture, hue)

    private fun draw(context: Context, picture: Int, hue: Float?): Bitmap {
        val size = (48 * context.resources.displayMetrics.density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        if (hue == null) paint.color = Color.WHITE
        else paint.shader = LinearGradient(
            0f, 0f, 0f, size.toFloat(),
            Color.HSVToColor(floatArrayOf(hue, .58f, .92f)), Color.HSVToColor(floatArrayOf(hue, .74f, .76f)),
            Shader.TileMode.CLAMP,
        )
        val round = size * .24f
        canvas.drawRoundRect(0f, 0f, size.toFloat(), size.toFloat(), round, round, paint)
        context.getDrawable(picture)?.mutate()?.apply {
            if (hue != null) setTint(Color.WHITE)
            val pad = (size * .21f).toInt()
            setBounds(pad, pad, size - pad, size - pad)
            draw(canvas)
        }
        return bitmap
    }
}

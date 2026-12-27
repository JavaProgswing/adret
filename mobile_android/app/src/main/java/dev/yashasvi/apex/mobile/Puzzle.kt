package dev.yashasvi.apex.mobile

import kotlin.random.Random

/** One short question with four answers, the same kinds the desktop asks (electron/services/puzzle.cjs). */
data class Puzzle(val ask: String, val choices: List<String>, val answer: String) {
    companion object {
        fun next(r: Random = Random.Default, kind: Int = r.nextInt(4)): Puzzle = when (kind) {
            0 -> {
                val a = r.nextInt(12, 20); val b = r.nextInt(4, 10); val c = r.nextInt(3, 20)
                val n = a * b - c
                of("$a × $b − $c", n, listOf(n + 10, n - 10, n + b, n - b, n + 2 * c, n + 2), r)
            }
            1 -> {
                val a = r.nextInt(2, 9); val d = r.nextInt(2, 6); val g = r.nextInt(1, 4)
                val row = (0..5).runningFold(a) { x, i -> x + d + g * i }
                val n = row[5]
                of(row.take(5).joinToString(", ") + ", ?", n, listOf(n - g, n + g, n + d, n - d, n + 1, n - 1), r)
            }
            2 -> {
                val m = r.nextInt(6, 13); val x = r.nextInt(70, 200); val n = x % m
                of("What is left when $x is divided by $m?", n, (0 until m).filter { it != n }.shuffled(r).take(6), r)
            }
            else -> {
                val from = r.nextInt(9, 20) * 60 + r.nextInt(1, 12) * 5
                val add = r.nextInt(13, 28) * 5
                val n = from + add
                of("What time is it $add minutes after ${clock(from)}?", n, listOf(n + 10, n - 10, n + 60, n - 60, n + 5, n - 5), r, ::clock)
            }
        }

        private fun clock(m: Int) = "%02d:%02d".format(m / 60 % 24, m % 60)

        private fun of(ask: String, n: Int, near: List<Int>, r: Random, show: (Int) -> String = { "$it" }): Puzzle {
            val others = near.filter { it != n && it >= 0 }.distinct().shuffled(r).take(3)
            return Puzzle(ask, (others + n).shuffled(r).map(show), show(n))
        }

        /** The second time in a day asks for one more. */
        fun needed(extrasUsed: Int) = 2 + extrasUsed.coerceIn(0, 1)
    }
}

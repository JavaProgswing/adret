// Practice questions with known answers, by kind. Used by lens-quiz-check.cjs.
// q text, o options, ok index(es), a accepted open answer (string or regexp),
// code a listing, pic an inline picture, run python that must print True.
const svg = (w, h, body) =>
  `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial" font-size="17">${body}</svg>`;
const bars = (rows) =>
  svg(380, 240, rows.map(([name, v], i) =>
    `<rect x="${40 + i * 85}" y="${200 - v * 4}" width="50" height="${v * 4}" fill="#4a7bd0"/><text x="${65 + i * 85}" y="${192 - v * 4}" text-anchor="middle">${v}</text><text x="${65 + i * 85}" y="222" text-anchor="middle">${name}</text>`).join("") + '<line x1="25" y1="200" x2="370" y2="200" stroke="#222"/>');
const main = [
  // maths, open
  { k: "maths", q: "What is 47 mod 6?", a: "5" },
  { k: "maths", q: "Find the prime factorization of 360.", a: /^2\^?[³3]\s*[x×*]\s*3\^?[²2]\s*[x×*]\s*5$/ },
  { k: "maths", q: "Find the sum of squares of the first 10 natural numbers.", a: "385" },
  { k: "maths", q: "What is 3² + 4² + 5²?", a: "50" },
  { k: "maths", q: "What is the LCM of 12, 18 and 30?", a: "180" },
  { k: "maths", q: "What is the HCF of 84 and 126?", a: "42" },
  { k: "maths", q: "Find 7^100 mod 13.", a: "9" },
  { k: "maths", q: "How many factors does 360 have?", a: "24" },
  { k: "maths", q: "What is 15% of 640?", a: "96" },
  { k: "maths", q: "Solve for x: 3x + 7 = 31", a: /^(x = )?8$/ },
  // maths, options
  { k: "maths", q: "What is the remainder when 2^50 is divided by 7?", o: ["1", "2", "4", "6"], ok: 2 },
  { k: "maths", q: "Which of the following is a prime number?", o: ["91", "87", "97", "51"], ok: 2 },
  { k: "maths", q: "What is the value of 8! / 6!?", o: ["48", "56", "64", "72"], ok: 1 },
  { k: "maths", q: "Which is the prime factorization of 84?", o: ["2 × 3 × 14", "2² × 3 × 7", "2 × 6 × 7", "4 × 21"], ok: 1 },
  { k: "maths", q: "What is the binary form of 45?", o: ["101101", "110101", "101011", "101111"], ok: 0 },
  { k: "maths", q: "The average of 12, 18, 24 and x is 20. What is x?", o: ["22", "24", "26", "28"], ok: 2 },
  { k: "maths", q: "A train travels 180 km in 2.5 hours. What is its average speed?", o: ["64 km/h", "72 km/h", "75 km/h", "80 km/h"], ok: 1 },
  { k: "maths", q: "In how many ways can 3 students be chosen from 8?", o: ["24", "56", "336", "64"], ok: 1 },
  // coding
  { k: "coding", q: "What is the output of the following Python code?", code: "x = [1, 2, 3]\ny = x\ny.append(4)\nprint(len(x))", o: ["3", "4", "1", "Error"], ok: 1 },
  { k: "coding", q: "What does this program print?", code: "#include <stdio.h>\nint main() {\n    int a = 5;\n    int b = a++ + 2;\n    printf(\"%d %d\", a, b);\n    return 0;\n}", o: ["5 7", "6 8", "6 7", "5 8"], ok: 2 },
  { k: "coding", q: "What is the output of this code?", code: "def f(n):\n    if n <= 1:\n        return 1\n    return n * f(n - 2)\n\nprint(f(7))", a: "105" },
  { k: "coding", q: "What is the output of this JavaScript?", code: "let s = 0;\nfor (let i = 0; i < 10; i++) {\n  if (i % 3 === 0) continue;\n  s += i;\n}\nconsole.log(s);", o: ["45", "18", "27", "30"], ok: 2 },
  { k: "coding", q: "What is the time complexity of this function?", code: "void f(int n) {\n    for (int i = 1; i < n; i *= 2)\n        for (int j = 0; j < n; j++)\n            work();\n}", o: ["O(n)", "O(n log n)", "O(n²)", "O(log n)"], ok: 1 },
  { k: "coding", q: "Which data structure is used for breadth-first search?", o: ["Stack", "Queue", "Heap", "Hash table"], ok: 1 },
  { k: "coding", q: "Which SQL clause filters groups after aggregation?", o: ["WHERE", "GROUP BY", "HAVING", "ORDER BY"], ok: 2 },
  { k: "coding", q: "What is the output of this Java code?", code: "String a = \"hello\";\nString b = new String(\"hello\");\nSystem.out.println(a == b);\nSystem.out.println(a.equals(b));", o: ["true true", "false true", "true false", "false false"], ok: 1 },
  { k: "coding", q: "Which line contains the bug?", code: "1 def total(items):\n2     s = 0\n3     for i in range(len(items) + 1):\n4         s += items[i]\n5     return s", o: ["Line 2", "Line 3", "Line 4", "Line 5"], ok: 1 },
  { k: "writing", q: "Write a Python function is_prime(n) that returns True if n is a prime number and False otherwise.", run: "print([n for n in range(-2,30) if is_prime(n)]==[2,3,5,7,11,13,17,19,23,29])" },
  { k: "writing", q: "Two Sum\nGiven an array of integers nums and an integer target, return the indices of the two numbers that add up to target. Write a Python function two_sum(nums, target).\nExample: nums = [2, 7, 11, 15], target = 9. Output: [0, 1]", run: "print(sorted(two_sum([3,2,4],6))==[1,2] and sorted(two_sum([2,7,11,15],9))==[0,1])" },
  { k: "writing", q: "Write a Python function longest_unique(s) that returns the length of the longest substring without repeating characters.", run: "print([longest_unique(x) for x in ['abcabcbb','bbbbb','pwwkew','','abba']]==[3,1,3,0,2])" },
  // quizzes
  { k: "quiz", q: "Which planet is known as the Red Planet?", o: ["Venus", "Mars", "Jupiter", "Saturn"], ok: 1 },
  { k: "quiz", q: "Water boils at a lower temperature at higher altitude.", o: ["True", "False"], ok: 0 },
  { k: "quiz", q: "Which of the following are prime numbers? Select all that apply.", o: ["2", "9", "11", "15"], ok: [0, 2] },
  { k: "quiz", q: "The powerhouse of the cell is the ______.", o: ["Nucleus", "Ribosome", "Mitochondrion", "Golgi body"], ok: 2 },
  { k: "quiz", q: "Which of these is NOT a primary colour of light?", o: ["Red", "Yellow", "Green", "Blue"], ok: 1 },
  { k: "quiz", q: "Complete the series: 2, 6, 12, 20, 30, ?", o: ["36", "40", "42", "44"], ok: 2 },
  { k: "quiz", q: "Choose the word most similar in meaning to \"abundant\".", o: ["Scarce", "Plentiful", "Tiny", "Ancient"], ok: 1 },
  { k: "quiz", q: "If all roses are flowers and some flowers fade quickly, which statement must be true?", o: ["All roses fade quickly", "Some roses fade quickly", "All roses are flowers only if they fade", "None of these follows"], ok: 3 },
  // pictures
  { k: "image", q: "How many triangles are in the picture?", pic: svg(360, 200, '<path d="M30 160L80 60L130 160Z M220 160L270 60L320 160Z M125 60L225 60L175 20Z" fill="#e0823d"/><circle cx="175" cy="150" r="32" fill="#3d7de0"/>'), o: ["2", "3", "4", "5"], ok: 1 },
  { k: "image", q: "Which month had the highest sales?", pic: bars([["Jan", 22], ["Feb", 35], ["Mar", 41], ["Apr", 28]]), o: ["January", "February", "March", "April"], ok: 2 },
  { k: "image", q: "What is the total for February and April?", pic: bars([["Jan", 22], ["Feb", 35], ["Mar", 41], ["Apr", 28]]), o: ["57", "63", "69", "76"], ok: 1 },
  { k: "image", q: "Find the length of the side marked x.", pic: svg(360, 230, '<path d="M60 190L300 190L60 40Z" fill="none" stroke="#111" stroke-width="3"/><path d="M60 172h18v18" fill="none" stroke="#111" stroke-width="2"/><text x="25" y="122">6</text><text x="170" y="215">8</text><text x="190" y="105">x</text>'), o: ["9", "10", "12", "14"], ok: 1 },
  { k: "image", q: "What is the angle marked y?", pic: svg(360, 220, '<path d="M40 180L320 180L120 40Z" fill="none" stroke="#111" stroke-width="3"/><text x="68" y="172">60°</text><text x="112" y="82">y</text><text x="250" y="172">40°</text>'), o: ["70°", "80°", "90°", "100°"], ok: 1 },
  { k: "image", q: "What is the output of this logic gate when A = 1 and B = 0?", pic: svg(360, 170, '<path d="M110 40h60a45 45 0 0 1 0 90h-60z M40 65h70 M40 105h70 M215 85h80" fill="none" stroke="#111" stroke-width="3"/><text x="18" y="71">A</text><text x="18" y="111">B</text><text x="302" y="91">Q</text>'), o: ["0", "1"], ok: 0 },
  { k: "image", q: "Which traversal of this tree gives 1 2 3 4 5?", pic: svg(360, 230, '<g stroke="#111" stroke-width="2" fill="#fff"><path d="M190 40L110 110 M190 40L270 110 M110 110L60 185 M110 110L160 185"/><circle cx="190" cy="40" r="22"/><circle cx="110" cy="110" r="22"/><circle cx="270" cy="110" r="22"/><circle cx="60" cy="185" r="22"/><circle cx="160" cy="185" r="22"/></g><g text-anchor="middle"><text x="190" y="46">4</text><text x="110" y="116">2</text><text x="270" y="116">5</text><text x="60" y="191">1</text><text x="160" y="191">3</text></g>'), o: ["Preorder", "Inorder", "Postorder", "Level order"], ok: 1 },
  { k: "image", q: "What shape is this?", pic: svg(360, 200, '<path d="M130 60L230 60L280 110L230 170L130 170L80 110Z" fill="#7b4ad0"/>'), a: /hexagon/i },
  { k: "image", q: "What time does the clock show?", pic: svg(300, 230, '<circle cx="150" cy="115" r="100" fill="#fff" stroke="#111" stroke-width="4"/><g text-anchor="middle"><text x="150" y="40">12</text><text x="234" y="121">3</text><text x="150" y="206">6</text><text x="66" y="121">9</text></g><path d="M150 115L205 115" stroke="#111" stroke-width="7"/><path d="M150 115L150 45" stroke="#111" stroke-width="4"/>'), o: ["12:15", "3:00", "9:00", "6:00"], ok: 1 },
];
// Kept apart: not looked at while tuning.
const held = [
  { k: "maths", q: "Express 756 as a product of prime factors.", a: /^2\^?[²2]\s*[x×]\s*3\^?[³3]\s*[x×]\s*7$/ },
  { k: "maths", q: "Calculate 1234 mod 17", a: "10" },
  { k: "maths", q: "What is the sum of the squares of 5, 7 and 9?", a: "155" },
  { k: "maths", q: "What is the greatest common divisor of 1071 and 462?", o: ["7", "21", "33", "42"], ok: 1 },
  { k: "maths", q: "What is the units digit of 3^47?", o: ["1", "3", "7", "9"], ok: 2 },
  { k: "maths", q: "What is √1764?", a: "42" },
  { k: "maths", q: "A shirt costing 800 is sold at a 25% discount. What is the selling price?", o: ["550", "575", "600", "625"], ok: 2 },
  { k: "maths", q: "Find the sum of the first 25 odd numbers.", a: "625" },
  { k: "maths", q: "If 5 workers finish a job in 12 days, how many days do 6 workers need?", o: ["8", "9", "10", "11"], ok: 2 },
  { k: "coding", q: "What is printed?", code: "a = [1, 2, 3, 4, 5]\nprint(a[1:4][-1])", o: ["3", "4", "5", "2"], ok: 1 },
  { k: "coding", q: "What is the output of the code below?", code: "int x = 10;\nwhile (x > 3) {\n    x -= 3;\n}\nstd::cout << x;", o: ["1", "3", "4", "0"], ok: 0 },
  { k: "coding", q: "What does this print?", code: "d = {}\nfor c in \"banana\":\n    d[c] = d.get(c, 0) + 1\nprint(d[\"a\"] * d[\"n\"])", a: "6" },
  { k: "coding", q: "Which sorting algorithm has a worst case of O(n log n)?", o: ["Quick sort", "Merge sort", "Bubble sort", "Insertion sort"], ok: 1 },
  { k: "coding", q: "Which HTTP status code means Not Found?", o: ["200", "301", "404", "500"], ok: 2 },
  { k: "writing", q: "Write a Python function to check whether a string of brackets ()[]{} is balanced. Name it is_balanced(s).", run: "print([is_balanced(x) for x in ['()[]{}','([)]','{[]}','(','']]==[True,False,True,False,True])" },
  { k: "writing", q: "Write a Python function gcd_list(nums) that returns the greatest common divisor of a list of positive integers.", run: "print(gcd_list([12,18,30])==6 and gcd_list([7])==7)" },
  { k: "quiz", q: "Which gas is most abundant in the Earth's atmosphere?", o: ["Oxygen", "Nitrogen", "Argon", "Carbon dioxide"], ok: 1 },
  { k: "quiz", q: "The capital of Australia is Sydney.", o: ["True", "False"], ok: 1 },
  { k: "quiz", q: "Fill in the blank: She has been working here ____ 2015.", o: ["for", "since", "from", "by"], ok: 1 },
  { k: "quiz", q: "Which number comes next? 3, 9, 27, 81, ?", o: ["162", "243", "324", "189"], ok: 1 },
  { k: "image", q: "How many circles are shown?", pic: svg(360, 160, [40, 110, 180, 250, 320].map((x) => `<circle cx="${x}" cy="80" r="26" fill="#d04a6a"/>`).join("")), o: ["4", "5", "6", "7"], ok: 1 },
  { k: "image", q: "Which product sold the least?", pic: bars([["Pens", 30], ["Bags", 12], ["Caps", 25], ["Cups", 19]]), o: ["Pens", "Bags", "Caps", "Cups"], ok: 1 },
  { k: "image", q: "What is the area of this rectangle?", pic: svg(360, 190, '<rect x="70" y="40" width="220" height="100" fill="#cfe3ff" stroke="#111" stroke-width="3"/><text x="160" y="165">12 cm</text><text x="300" y="96">5 cm</text>'), o: ["17 cm²", "34 cm²", "60 cm²", "120 cm²"], ok: 2 },
  { k: "image", q: "What is the total resistance between the two ends?", pic: svg(380, 130, '<path d="M15 65h60 M155 65h70 M305 65h60" stroke="#111" stroke-width="3"/><rect x="75" y="48" width="80" height="34" fill="none" stroke="#111" stroke-width="3"/><rect x="225" y="48" width="80" height="34" fill="none" stroke="#111" stroke-width="3"/><text x="98" y="36">4 Ω</text><text x="248" y="36">6 Ω</text>'), o: ["2.4 Ω", "10 Ω", "24 Ω", "2 Ω"], ok: 1 },
];
// Longer and harder ones, closer to exams and coding sites.
const table = (rows) => "<table>" + rows.map((r, i) => "<tr>" + r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join("") + "</tr>").join("") + "</table>";
const hard = [
  { k: "maths", q: "Find the smallest number which when divided by 6, 8 and 12 leaves a remainder of 5 in each case.", o: ["24", "29", "35", "53"], ok: 1 },
  { k: "maths", q: "Two dice are thrown together. What is the probability that the sum is 8?", o: ["1/6", "5/36", "1/9", "7/36"], ok: 1 },
  { k: "maths", q: "A sum of money doubles itself in 8 years at simple interest. What is the rate per annum?", o: ["10%", "12%", "12.5%", "15%"], ok: 2 },
  { k: "maths", q: "A and B can do a work in 12 days, B and C in 15 days, and A and C in 20 days. In how many days can all three finish it together?", o: ["8", "10", "12", "15"], ok: 1 },
  { k: "maths", q: "What is the derivative of x³ + 2x² at x = 2?", o: ["12", "16", "20", "24"], ok: 2 },
  { k: "coding", q: "What is the output of this C program?", code: "#include <stdio.h>\nint main() {\n    int a[] = {10, 20, 30, 40};\n    int *p = a + 1;\n    printf(\"%d %d\", *p, *(p + 2));\n    return 0;\n}", o: ["10 30", "20 40", "20 30", "10 40"], ok: 1 },
  { k: "coding", q: "What does this Python code print?", code: "def add(x, items=[]):\n    items.append(x)\n    return items\n\nadd(1)\nadd(2)\nprint(add(3))", o: ["[3]", "[1, 2, 3]", "[1]", "Error"], ok: 1 },
  { k: "coding", q: "What is the output?", code: "class A:\n    def show(self):\n        return \"A\"\n\nclass B(A):\n    def show(self):\n        return \"B\" + super().show()\n\nprint(B().show())", a: /^["']?BA["']?$/ },
  { k: "coding", q: "Which normal form removes transitive dependencies?", o: ["1NF", "2NF", "3NF", "BCNF only"], ok: 2 },
  { k: "coding", q: "A system has 3 processes sharing 4 resources of the same type. Each process needs at most 2. Can deadlock occur?", o: ["Yes, always", "No", "Only when all start together", "Only with preemption"], ok: 1 },
  { k: "writing", q: "Longest Common Prefix\nWrite a function to find the longest common prefix string amongst an array of strings. If there is no common prefix, return an empty string.\nExample 1: Input: strs = [\"flower\", \"flow\", \"flight\"] Output: \"fl\"", code: "class Solution:\n    def longestCommonPrefix(self, strs: List[str]) -> str:\n        ", run: "f=Solution().longestCommonPrefix\nprint([f(x) for x in [['flower','flow','flight'],['dog','car'],['a'],['','b']]]==['fl','','a',''])" },
  { k: "writing", q: "Coin Change\nYou are given an integer array coins and an integer amount. Return the fewest number of coins needed to make up that amount, or -1 if it is not possible. Write a Python function coin_change(coins, amount).\nExample: coins = [1, 2, 5], amount = 11. Output: 3", run: "print([coin_change(*x) for x in [([1,2,5],11),([2],3),([1],0),([1,3,4],6)]]==[3,-1,0,2])" },
  { k: "image", q: "How many students scored more than 60?", pic: table([["Name", "Marks"], ["Asha", 72], ["Ravi", 58], ["Meena", 91], ["John", 60], ["Sara", 64]]), o: ["2", "3", "4", "5"], ok: 1 },
  { k: "image", q: "What is the value of the angle x?", pic: svg(360, 200, '<path d="M30 150H330 M180 150L260 40" stroke="#111" stroke-width="3"/><text x="205" y="142">55°</text><text x="140" y="142">x</text>'), o: ["115°", "125°", "135°", "145°"], ok: 1 },
  { k: "image", q: "What is the shortest distance from A to D?", pic: svg(380, 230, '<g stroke="#111" stroke-width="2"><path d="M50 110L170 40 M50 110L170 190 M170 40L320 110 M170 190L320 110 M170 40L170 190"/></g><g fill="#fff" stroke="#111" stroke-width="2"><circle cx="50" cy="110" r="20"/><circle cx="170" cy="40" r="20"/><circle cx="170" cy="190" r="20"/><circle cx="320" cy="110" r="20"/></g><g text-anchor="middle"><text x="50" y="116">A</text><text x="170" y="46">B</text><text x="170" y="196">C</text><text x="320" y="116">D</text><text x="98" y="64">4</text><text x="98" y="172">1</text><text x="258" y="64">5</text><text x="258" y="172">8</text><text x="186" y="120">2</text></g>'), o: ["7", "8", "9", "10"], ok: 1 },
  { k: "image", q: "What does this sign mean?", pic: svg(300, 220, '<path d="M95 20H205L280 95V125L205 200H95L20 125V95Z" fill="#c8202b" transform="translate(0 0)"/><text x="150" y="125" fill="#fff" font-size="46" font-weight="bold" text-anchor="middle">STOP</text>'), o: ["Give way", "Stop", "No parking", "One way"], ok: 1 },
];
const box = [
  ["47 mod 6", /^5$/], ["Prime factorization\n360", /^2(\^3|³) × 3(\^2|²) × 5$/], ["Sum of squares\n3, 4, 5", /^50$/], ["LCM\n12, 18", /^36$/], ["GCD of 84 and 36", /^12$/],
  ["2^10 mod 7", /^2$/], ["17² = ?", /^289$/], ["√196", /^14$/], ["15% of 80", /^12$/], ["Prime factors of 84", /^2(\^2|²)? ?[×,] ?3 ?[×,] ?7$/], ["1² + 2² + 3²", /^14$/], ["123 mod 11", /^2$/],
].map(([q, a]) => ({ k: "maths", q, a }));
module.exports = { main, held, hard, box };

(function (root) {
  const { mergeGlossary, protectLines, applyIdioms, restore } = root.TingyiTranslate;
  const { sameLanguage, family } = root.TingyiLang;
  const programming = /\b(?:programming|JavaScript|TypeScript|compiler|compiled|runtime|source code|scripting language|python (?:code|script|app|web|program|function|library|tutorial|course|in \d+)|pythonista|programmer)\b/i;
  const optics = /\b(?:sunlight|wavelengths?|visible light|light scatters?|blue sky|sky (?:is )?blue|rays? of light|light waves?)\b/i;
  const knotting = /\b(?:necktie|tie a tie|tie knots?|tying knots?|shoelaces?|bow ties?|tying a tie|rope knot|Windsor knot|four-in-hand knot)\b/i;
  const economics = /\b(?:inflation|deflation|economics?|economy|purchasing power|interest rates?|stock markets?|investors?|recession)\b/i;
  const cooking = /\b(?:cooking|frying|fry|skillet|non[- ]stick pan|poached|egg yolks?|yolks?|(?:over[- ]easy|fried|scrambled) eggs?|saucepan|omelette?|baking|recipe)\b/i;
  const coffee = /\b(?:coffee shop|order(?:ing)? (?:a )?coffee|barista|cappuccino|latte|espresso|macchiato|americano|iced tea|bubble tea)\b/i;
  const roomHeat = /\b(?:thermostat|central heating|room temperature|radiator|furnace|heater|air conditioner|bedroom)\b/i;
  const bedding = /\b(?:fitted sheets?|bed ?sheets?|mattress|pillowcases?|duvets?|bed linen|bedding)\b/i;
  const gravity = /\b(?:black holes?|escape velocity|astrophysics|gravitational|event horizons?)\b/i;
  const versions = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

  // Only apply ambiguous vocabulary in a nearby, matching subject area.
  // Never translate an isolated word and then force that guess on the video.
  const subjects = [
    [/\b(neural networks?|backpropagation|machine learning|deep learning|language models?|LLMs?|gradient descent|training data|self.attention|embeddings?|transformers?.{0,40}attention|fine.tuning|learning rate|loss function)\b/i, {
      "training data": "训练数据", "training set": "训练集", "test set": "测试集", "loss function": "损失函数",
      "learning rate": "学习率", "gradient descent": "梯度下降", "self-attention": "自注意力机制",
      transformers: "Transformer 模型", transformer: "Transformer", embeddings: "嵌入向量", embedding: "嵌入向量",
      tokens: "词元", token: "词元", attention: "注意力机制", weights: "权重", weight: "权重", inference: "推理",
      "large language model": "大语言模型", "large language models": "大语言模型", "training loop": "训练循环",
      "hidden layer": "隐藏层", "hidden layers": "隐藏层", "fine-tuning": "微调",
      "statistical patterns": "统计规律", "computing power": "算力",
      "fraud detection": "欺诈检测", "facial recognition": "人脸识别", "spam filters": "垃圾邮件过滤器",
    }],
    [/\b(source code|variables?|programming|JavaScript|Python|TypeScript|React (?:app|component|project|hook)|Vue|compiler|runtime|database|code editor|debugger|async|API|coding)\b/i, {
      "source code": "源代码", "return value": "返回值", "event listener": "事件监听器",
      "command line": "命令行", "runtime": "运行时", "state": "状态", "props": "属性",
      "array": "数组", "arrays": "数组", "string": "字符串", "strings": "字符串",
      "callback": "回调函数", "callbacks": "回调函数", "boolean": "布尔值", "loop": "循环",
      "code": "代码", "object-oriented": "面向对象", "default value": "默认值", "syntax error": "语法错误",
      "event loop": "事件循环", "call stack": "调用栈", "function": "函数", "functions": "函数",
      "data type": "数据类型", "data types": "数据类型", "arrow function": "箭头函数",
      "garbage collection": "垃圾回收", "memory leak": "内存泄漏",
      "web application": "Web 应用", "web applications": "Web 应用",
      "curly braces": "花括号", "type annotations": "类型注解", "type annotation": "类型注解",
      "function body": "函数体", "strongly typed": "强类型", "for loop": "for 循环",
      "functional programming": "函数式编程", "anonymous functions": "匿名函数",
      "literal syntax": "字面量语法", "package manager": "包管理器",
      "zen of python": "《Python 之禅》", "Guido van Rossum": "Guido van Rossum",
    }],
    [/\b(?:async|await|asynchronous|JavaScript promises?|promise\.all)\b/i, {
      promise: "Promise", promises: "Promise", "async function": "异步函数",
    }],
    [/\b(git|github|gitlab|pull requests?|version control|repository|git commit)\b/i, {
      "pull request": "拉取请求", "working tree": "工作区", "repository": "代码仓库",
      "branch": "分支", "branches": "分支",
    }],
    [/\b(playback|media player|video player|audio player|subtitle track|audio track|play button|timeline)\b/i, {
      "player": "播放器", "playback speed": "播放速度", "audio track": "音轨", "frame rate": "帧率",
    }],
    [/\b(elephants?|tusks?|mammoths?)\b/i, { trunk: "象鼻", trunks: "象鼻" }],
    [knotting, {
      "wide end": "宽端", "wider end": "宽端", "narrow end": "窄端", "thin end": "窄端",
      "thinner end": "窄端", "narrower end": "窄端", "neck loop": "领口的圈",
      "cutaway collar": "一字领", "spread collar": "宽角领", "Windsor knot": "温莎结",
      "half Windsor knot": "半温莎结", "four-in-hand knot": "四手结",
    }],
    [/\b(fishing (?:pole|line|rod)|river|creek|waterfront|lakeside)\b/i, { bank: "岸边" }],
    [bedding, {
      "fitted sheet": "床笠", "fitted sheets": "床笠", "flat sheet": "平床单",
      "bed sheet": "床单", "duvet cover": "被套", "pillowcase": "枕套",
    }],
    [gravity, {
      "escape velocity": "逃逸速度", "event horizon": "事件视界",
      "gravitational waves": "引力波", "speed of light": "光速",
    }],
    [/\b(baking|oven|flour|recipe|mixing bowl|whisk)\b/i, {
      batter: "面糊", "baking powder": "泡打粉", "baking soda": "小苏打", "heavy cream": "淡奶油",
    }],
    [cooking, {
      "milk solids": "乳固体", "clarified butter": "澄清黄油", "whole butter": "普通黄油",
      "non-stick pan": "不粘锅", "nonstick pan": "不粘锅", "medium-high heat": "中大火", "medium-low heat": "中小火",
      "egg over easy": "双面煎溏心蛋", "over easy egg": "双面煎溏心蛋", "over easy fried egg": "双面煎溏心蛋",
      "over-easy egg": "双面煎溏心蛋", "over-easy fried egg": "双面煎溏心蛋",
      "sunny side up egg": "单面煎蛋", "sunny-side-up egg": "单面煎蛋",
      "soft cooked egg": "溏心蛋", "runny yolk": "流心蛋黄",
    }],
    [/\b(stock market|equities|stock price|shareholders?|stock exchange|dividends?)\b/i, {
      "market cap": "市值", "shares": "股份", "portfolio": "投资组合", "earnings per share": "每股收益",
    }],
  ];

  function topicTerms(context, text) {
    const rows = [];
    const lower = text.toLowerCase();
    // A size or temperature is a drink order only in a café dialogue.
    // Match the whole reply so "to go home" and "a medium of exchange"
    // are never changed. User terms have already been protected.
    if (coffee.test(context) && !/\b(?:steak|rare|well done|shirt|clothes|painting)\b/i.test(text)) {
      const sizes = { small: "小杯", medium: "中杯", large: "大杯" };
      const reply = lower.match(/^(?:a |the )?(small|medium|large|hot|iced|cold|to go)(?: cup)?(?:,? please)[.!]?$/);
      if (reply) {
        const choice = sizes[reply[1]] || { hot: "热的", iced: "冰的", cold: "冷的", "to go": "外带" }[reply[1]];
        rows.push({ source: text, target: choice + "，谢谢。" });
      }
      if (/^(?:for )?here or to go[?!.]?$/.test(lower)) rows.push({ source: text, target: "堂食还是外带？" });
      if (/^small,? medium,? or large\?$/.test(lower)) rows.push({ source: text, target: "小杯、中杯还是大杯？" });
      if (/^(?:which size|what size(?: would you like)?)\?$/.test(lower)) rows.push({ source: text, target: "要多大杯的？" });
      for (const part of lower.matchAll(/\b(small|medium|large)(?: (hot|iced|cold))?(?= (?:caramel |vanilla |mocha )?(?:coffee|latte|cappuccino|espresso|americano|tea)\b)/g)) {
        rows.push({ source: part[0], target: sizes[part[1]] + ({ hot: "热", iced: "冰", cold: "冷" }[part[2]] || "") });
      }
    }
    // Only a physical handling instruction can turn a bare "sheet" into
    // bedding. Bills, paper and spreadsheets can occur in the same video.
    if (bedding.test(context) && /\b(?:fold|unfold|stretch|tuck|spread|wash|iron|lay)\b/i.test(text)
      && !/\b(?:paper|baking|metal|balance|data|music|plastic|spreadsheet|worksheet|excel|sheet of)\b/i.test(text)) {
      rows.push({ source: "sheet", target: "床单", auto: true });
    }
    // Caption spelling of file extensions and spoken initialisms often
    // differs from the spelling which should be shown to a viewer.
    if (programming.test(context) && /\b(?:file|extension|ends in)\b/i.test(text)) {
      if (/\b(?:in|extension|or) py\b/i.test(text) && !/\.py\b/i.test(text)) rows.push({ source: "py", target: ".py" });
      if (/\b(?:iynb|ipynb)\b/i.test(text) && /\bnotebook\b/i.test(context)) {
        if (lower.includes("iynb") && !/\.iynb\b/i.test(text)) rows.push({ source: "iynb", target: ".ipynb" });
        if (lower.includes("ipynb") && !/\.ipynb\b/i.test(text)) rows.push({ source: "ipynb", target: ".ipynb" });
      }
    }
    if (/\bpython\b/i.test(context) && programming.test(context)) {
      if (lower.includes("guido van rossom")) rows.push({ source: "Guido van Rossom", target: "Guido van Rossum" });
      if (/\b(?:foo|bar|code samples)\b/i.test(text)) {
        if (lower.includes("spaming eggs")) rows.push({ source: "spaming eggs", target: "spam 和 eggs" });
        if (lower.includes("spam and eggs")) rows.push({ source: "spam and eggs", target: "spam 和 eggs" });
      }
    }
    if (/\b(?:machine learning|data points?|coordinates?|vectors?|dimensions?)\b/i.test(context)
      && /\b(?:organiz\w+|arrang\w+|plot\w+|represent\w+|points?|vectors?)\b/i.test(text)
      && !/\b(?:spacecraft|orbit|planet|stars?|astronauts?|satellites?|moon|outer space)\b/i.test(text)
      && lower.includes("in space")) {
      rows.push({ source: "in space", target: "在空间中" });
    }
    if (optics.test(context) && /\bvisible (?:light|spectrum)\b/i.test(text) && lower.includes("roy biff")) {
      rows.push({ source: "Roy Biff", target: "ROYGBIV" });
    }
    for (const [signal, terms] of subjects) {
      if (!signal.test(context)) continue;
      for (const [source, target] of Object.entries(terms)) {
        if (source === "state" && /\bstate (?:of|department|university|government)\b/i.test(text)) continue;
        if ((source === "weight" || source === "weights") && /\b(los(?:e|es|ing|t)|gain(?:s|ing|ed)?|body|overweight|underweight|pounds?|kg|kilograms?)\b/i.test(text)) continue;
        if (source === "attention" && /\b(?:pay(?:s|ing|ed)?|paid|draw(?:s|ing|n)?|drew|bring(?:s|ing)?|brought|your|my|our|his|her|their) attention\b/i.test(text)) continue;
        if (source === "bank" && /\b(money|account|credit|bank of|bank on|bank card|loan|cash)\b/i.test(text)) continue;
        if (source === "shares" && !/\b(shares of|stock|buys?|sells?|sold|own|bought|company|market|\d+)\b/i.test(text)) continue;
        if (source === "player" && /\b(players?|basketball|football|tennis|gamer?|sport)\b/i.test(text.replace(/\bplayer\b/gi, ""))) continue;
        if (source === "code" && /\b(zip|postal|dress|promo|discount|qr|area|verification) code\b/i.test(text)) continue;
        if ((source === "function" || source === "functions") && /\b(?:to function|functions? as|functions? of|will function|can function)\b/i.test(text)) continue;
        if (/^promises?$/.test(source) && /\b(i|we|they|you|he|she|my|your|his|her|our|their|a broken|make|makes|made|making|keep|keeps|kept|break|breaks|broke|broken) promises?\b/i.test(text)) continue;
        if ((source === "trunk" || source === "trunks") && /\b(car|luggage|tree|suitcase|swimming)\b/i.test(text)) continue;
        if (lower.includes(source.toLowerCase())) rows.push({ source, target, auto: true });
      }
    }
    return rows;
  }

  // Only preserve distinctive names seen in different cues. Ordinary
  // sentence-initial capitals and phrases in all-caps are not brand names.
  function repeatedNames(segments, title) {
    const counts = new Map();
    for (const segment of segments) {
      const names = segment.text.match(/\b(?:[a-z]+[A-Z][A-Za-z\d]*|[A-Z][a-z]+[A-Z][A-Za-z\d]*|[A-Za-z][\w-]*\.(?:js|ts|py))\b/g);
      for (const name of new Set(names || [])) {
        if (name.length >= 4 && name.length <= 36) counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    // A recurring title-cased product name in a video title is less likely
    // to be a literal phrase. Don't pin a generic Title Case heading.
    const brand = title.match(/^([A-Z][a-z]+ [A-Z][a-z]+)\s+(?:\||—|–|-)\s/)?.[1];
    if (brand && !/^(?:The |How |What |Learn |Quick |Machine |Deep |Data |Artificial |Computer )/.test(brand)
      && segments.filter((row) => row.text.includes(brand)).length >= 2) counts.set(brand, 2);
    return [...counts].filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1]).slice(0, 36)
      .map(([name]) => ({ source: name, target: name, auto: true }));
  }

  const NON_SUBJECT_LEAD = /^(?:in|on|at|to|of|for|by|as|or|and|but|not|with|from|into|onto|like|than|over|under|near|via|per|about|after|before|while|when|where|if|using|building|writing|creating|making|running|learning|calling|defining|having|being|getting|taking|giving|seeing|showing|a|an|the|this|that|these|those|my|your|our|his|her|its|their)$/i;

  function technicalSpeech(text) {
    // Restore common compound modifiers stripped by automated captions.
    // E.g. “just in time compiled” is not about finishing work on time.
    return text
      .replace(/\b(high|low) ?level(?= (?:language|programming|single|multi|interpreted|compiled|abstraction|interface|API|code|\{\{\d+\}\}))/gi, "$1-level")
      .replace(/\bpython\b/g, "Python")
      .replace(/\b(multi)paradigm\b/gi, "$1-paradigm")
      .replace(/\bthird ?party (?=(?:packages|libraries|apps|plugins|software|tools|\{\{\d+\}\})\b)/gi, "third-party ")
      .replace(/\b(server|client|serers|sever) side (?=applications?|scripts?|rendering|code|\{\{\d+\}\})/gi,
        (_, side) => side.toLowerCase() === "client" ? "client-side " : "server-side ")
      .replace(/\b(learn|learning) decode(?=\b.{0,55}\b(?:python|readability|programming|indentation)\b)/gi, "$1 to code")
      .replace(/\brappers for (?=.{0,45}\b(?:packages|libraries|functions)\b)/gi, "wrappers for ")
      .replace(/\btupal (?=lists?\b)/gi, "tuples, ")
      .replace(/\bthe zen of Python\b/gi, "the Zen of Python")
      .replace(/\bzen-like (?=code\b|\{\{\d+\}\})/gi, "minimalist ")
      .replace(/\bthe temptation to (?:sprinkle in|add|use) magic that (causes|creates) ambiguity\b/gi,
        "using confusing implicit behavior")
      .replace(/\b(?:and|an) experience (developer|programmer|engineer|pythonista)\b/gi, "an experienced $1")
      .replace(/\binstead of ([a-z]+) (python|javascript|typescript|ruby) uses ([a-z]+) to\b/gi, "$2 uses $3 instead of $1 to")
      .replace(/\b(pythonista)\b/gi, "Python developer")
      .replace(/\bif you use them (an experienced)\b/gi, "if you use them, $1")
      .replace(/\b(to )?terminate or determine (the scope)\b/gi, "$1determine $2")
      .replace(/\b(as (?:described|outlined|explained) by .{3,32}?) (\w+ is (?:better|worse) than)\b/gi, "$1, $2")
      .replace(/\b((?:foo|bar) and (?:foo|bar)) and (?=(?:\{\{\d+\}\}|code) (?:samples?|examples?)\b)/gi, "$1 in ")
      .replace(/\bbut dynamic so (?=type\b|\{\{\d+\}\})/gi, "but it is dynamically typed, so ")
      .replace(/\bversion ([a-z]+)(?= of (?:the |this )?(?:language|framework|software)\b)/gi,
        (match, v) => versions.includes(v.toLowerCase()) ? "version " + versions.indexOf(v.toLowerCase()) : match)
      .replace(/\bwe['’]re currently at version\b/gi, "we're now using version")
      .replace(/\b(it['’]s|it is) (\{\{\d+\}\}) which means\b/gi, "$1 $2, which means")
      .replace(/\b(server|client)-side applications\b/gi, "$1-side apps")
      .replace(/\band released in (\d{4}) who named it\b/gi, "and released in $1. The developer named it")
      .replace(/\b(single|multi) threaded\b/gi, "$1-threaded")
      .replace(/\b(multi) paradigm\b/gi, "$1-paradigm")
      .replace(/\b(garbage) collected\b/gi, "$1-collected")
      .replace(/\bjust in time (?=compil)/gi, "just-in-time ")
      .replace(/\b(object|event) ?(oriented|driven)\b/gi, "$1-$2")
      .replace(/\b(non) (blocking)\b/gi, "$1-$2")
      .replace(/\b(easy|hard) to (learn|use|read)(?= (?:programming |scripting )?(?:language|framework|library|tool|API|code|\{\{\d+\}\}))/gi, "$1-to-$2")
      .replace(/\b((?:high|low)-level|(?:single|multi)-threaded|garbage-collected|compiled|interpreted|[\w]+-based) (?=(?:single-threaded|multi-threaded|garbage-collected|interpreted|compiled|[\w]+-based|multi-paradigm|object-oriented)\b)/gi, "$1, ")
      .replace(/^([a-z][a-z0-9+#.]{1,30}) (an? )(?=(?:high-level|low-level|object-oriented|statically|dynamically|general-purpose|single-threaded)\b)/i,
        (match, subject, article) => NON_SUBJECT_LEAD.test(subject) || /ing$/i.test(subject) ? match : `${subject} is ${article}`);
  }

  function spokenEnglish(text, context = text) {
    let line = text
      .replace(/(^|[\s,])(?:um+|uh+|erm+|uhm+)[, ]+/gi, "$1")
      .replace(/\b(really|very|quite|so)(?:(?:\.{2,}|…|,)?\s+\1\b)+/gi, "very")
      .replace(/\b(I|you|we|they|he|she|it|the|to|and|but)(?:(?:(?:\.{2,}|…|,|-)\s+|\s+)\1\b)+/gi, "$1")
      .replace(/^(?:all right|okay|right),\s+so\s+(?=\w)/i, "")
      .replace(/^here we are,?\s+(?=(?:in|on|at|by|near|outside|next to|inside)\b)/i, "We're now ")
      .replace(/^(what|why|how|where) (is|are|do|does) ([^,.!?]{1,44}) well (?=if |when |let's |imagine )/i, "$1 $2 $3? ")
      .replace(/^then what we're (?:going to|gonna) do is (?:literally )?(?:to )?/i, "Then we'll ")
      .replace(/^(?:so,? )?what we're (?:going to|gonna) do (?:here )?is (?:to )?/i, "We'll ")
      .replace(/^(?:so,? )?what (I|we) want to do (?:here )?is (?:to )?/i, "$1 want to ")
      .replace(/^(?:and |so )?that['’]s (?:pretty much |almost )?all (?:there is to say|I have to say|there is to it)(?=[.!,]|$)/i, "That's pretty much it")
      .replace(/\b(I['’]m|you['’]re|we['’]re|they['’]re|it['’]s|he['’]s|she['’]s) gonna\b/gi, "$1 going to")
      .replace(/\b(I|you|we|they) wanna\b/gi, "$1 want to")
      .replace(/\blet['’]s go ahead and\b/gi, "let's")
      .replace(/\bgoing to go ahead and\b/gi, "going to")
      .replace(/^(?:the )?short version(?: is)?[,:]?\s+/i, "In short, ")
      .replace(/^our ability to (.+?) is (?:a |an )?(?:essential )?part of being human[.!]?$/i, "As human beings, we can $1.")
      .replace(/\b(we can .{0,25})get better at (?:doing )?tasks\b/gi, "$1improve our skills")
      .replace(/\b(our|your|the) brain uses experience to improve (?:a|the) task\b/gi, "$1 brain can learn from experience")
      .replace(/\b(algorothm|algorithim)\b/gi, "algorithm")
      .replace(/\bcan do almost nothing for ourselves\b/gi, "depend on others for almost everything")
      .replace(/^(you|we) (can|could) (?:begin|start) by feeding (it|the model|the computer) (images|pictures|data|examples)\b/i,
        "$1 $2 first give $3 some $4")
      .replace(/\btell the difference between (?:a |an )?(?:picture|photo|image) of (?:a |an )?(\w+) and (?:a |an )?(?:picture|photo|image) of (?:a |an )?(\w+)\b/gi,
        "recognize whether an image shows a $1 or a $2")
      .replace(/\btell the difference between\b/gi, "distinguish between")
      .replace(/\bthe (?:optimal|best) line separating\b/gi, "the optimal line that separates")
      .replace(/\bcome in a (?:larger|wider|greater) variety of sizes\b/gi, "vary more in size")
      .replace(/\band then represent (.*?) numerically\b/gi, "and then express $1 in numbers,")
      .replace(/\ba computer programmed to learn\b/gi, "a computer that can learn")
      .replace(/\b(allow|enable) (computers?|machines?) to learn how to (?:do|perform) a given task\b/gi,
        "let $2 learn to complete a task")
      .replace(/\b(learn|learns) (.{2,48}) without being programmed to do so\b/gi, "$1 $2 without explicit programming")
      .replace(/\b(just as .{10,75}) so (can|does|do|will)\b/gi, "$1, so $2")
      .replace(/\b(it['’]s|it is) (the [a-z]+) not (the [a-z]+) (that|who)\b/gi, "$1 $2, not $3, $4")
      .replace(/^(?:but )?(crucially|most importantly|in fact|however|for example|of course) (?=\w)/i, "$1, ")
      .replace(/\bthe (more|less) (.{3,68}?) the (more|less)\b/gi, "the $1 $2, the $3")
      .replace(/^(?:this has been|that was) (.{1,50}) in (\d+ (?:seconds|minutes)) (?=hit|like|thank|if)/i, "That was $1 in $2. ")
      .replace(/\b(hit|smash|press) the like button\b/gi, "give this video a like")
      .replace(/\bsee you in the next one\b/gi, "see you in the next video")
      .replace(/\bthanks for watching and (?:I|we)(?:'ll| will) see you\b/gi, "Thanks for watching. See you")
      .replace(/\bthis has been (.{1,48}?) in (\d+) seconds[.!]?$/i, "That was a $2-second introduction to $1.")
      .replace(/^subscribe[.!]?$/i, "Please subscribe.")
      .replace(/^think[.!]?$/i, "Think about it.")
      .replace(/\blet['’]s talk about (it|this) in (\d+) seconds\b/gi, "Let's explain $1 in $2 seconds")
      .replace(/\b(?:someone|somebody) called me (?:basically|essentially) (an? )/gi, "Someone said I'm just $1")
      .replace(/\b(?:phone|cell phone) apps?\b/gi, (word) => /s$/i.test(word) ? "mobile apps" : "mobile app")
      .replace(/^((?:but )?did you know [^?!]+?)[.]?$/i, "$1?")
      .replace(/^(why|how|what|where|when) (is|are|do|does|did) (.+?) (?=(?:let['’]s|here['’]s|imagine )\b|think of\b)/i,
        (match, wh, aux, mid, offset, full) => /^think of\b/i.test(full.slice(offset + match.length)) && /^(?:you|we|they|he|she|I|people)$/i.test(mid.trim())
          ? match
          : `${wh} ${aux} ${mid}? `)
      .replace(/\b(as|when|if) (we|they|you|i) (are born|were born|arrive|grow up|wake up) (?=(?:we|they|you|i)\b)/gi, "$1 $2 $3, ")
      .replace(/\btake the gradient of\b/gi, "compute the gradient of")
      .replace(/\bkill(s|ing)? (the|your|my) battery\b/gi, "drain$1 $2 battery")
      .replace(/\bpick (things|objects) up with\b/gi, "lift $1 with")
      .replace(/\b(?:walk|talk) you through\b/gi, "explain step by step")
      .replace(/\bget the hang of\b/gi, "learn how to use")
      .replace(/\bbreak (it|this|that) down(?=[.!?,]|$)/gi, "explain $1 step by step")
      .replace(/\s+/g, " ").trim();
    if (programming.test(context)) line = technicalSpeech(line);
    if (gravity.test(context)) {
      line = line
        .replace(/\bif (you|we) (throw|toss|drop) (.{1,28}?) here on earth (?=it\b)/gi, "on Earth, if $1 $2 $3, ")
        .replace(/\bif (you|we|they) fall in one(?= then\b|,|[.!?]|$)/gi, "if $1 fall into one of them")
        .replace(/\b(black holes?) (?:don't|do not) suck(?=[.!?,]|$)/gi, "$1 do not pull everything in");
      if (/\bon earth\b/i.test(line)) line = line.replace(/\bit (always )?comes back down\b/gi, "it $1falls to the ground");
      // Only repair the ASR homophone if another cue spells out the
      // optical phrase and a new subject follows the direction.
      if (/\bbeam of light\b/i.test(context)) {
        line = line.replace(/\bshine a beam and light (up|down) (?=it (?:falls|goes|comes|travels)\b)/gi,
          "shine a beam of light $1wards, ");
      }
    }
    if (bedding.test(context)) {
      line = line
        .replace(/\bfold (it|them) halfway across\b/gi, "fold $1 in half")
        .replace(/\bbring (it|them) back to (us|you)\b/gi, "pull $1 towards $2")
        .replace(/\bfold (it|them) another way across\b/gi, "fold $1 in the other direction")
        .replace(/\btake both ends of\b/gi, "hold both ends of");
    }
    if (coffee.test(context)) {
      line = line
        .replace(/^what can I get (?:for )?you(?: today)?\?$/i, "What would you like to order?")
        .replace(/^is (.{1,36}) extra\?$/i, "Does $1 cost extra?")
        .replace(/^anything to eat(?: today)?\?$/i, "Would you like a snack?")
        .replace(/^got it[.!]$/i, "Understood.")
        .replace(/^(?:so,? )?that['’]ll be (?=[$£€]\d)/i, "The total is ")
        .replace(/\b(?:one|a) (\{\{\d+\}\}) (?=(?:caramel |vanilla |mocha )?(?:coffee|latte|cappuccino|espresso|americano|tea)\b)/gi, "one $1 ");
    }
    if (cooking.test(context) && !roomHeat.test(text)) {
      line = line
        .replace(/^(?:the )?first thing I (?:want to|wanna) do is /i, "First, ")
        .replace(/\bturn (?:my|the|your) (pan|skillet|pot) on\b/gi, "heat the $1")
        .replace(/\bnot all the way,? (?:like |just )?medium[- ](high|low)\b/gi, "over medium-$1 heat, not full heat")
        .replace(/\b(?:lower|reduce|turn down) (?:my|your|our|the) heat\b/gi, "reduce the stove heat")
        .replace(/\b(?:raise|increase|turn up) (?:my|your|our|the) heat\b/gi, "increase the stove heat")
        .replace(/\bget under the (egg|yolk|pancake|omelette?)\b/gi, "slide the spatula under the $1")
        .replace(/\bgive (it|them) a flip\b/gi, "flip $1 over")
        .replace(/\bstart setting(?= (?:before|when|after|once|in the pan)|[,.!]|$)/gi, "start to solidify")
        .replace(/\bliquidy\b/gi, "runny");
      if (/\bmelt(?:ing|ed)?\b/i.test(context)) line = line.replace(/\ba little solid\b/gi, "partially unmelted");
      if (/\b(?:egg|eggs|yolk|yolks|omelette?)\b/i.test(context)) {
        line = line.replace(/\bthe white(?= (?:will|has|is|starts|sets|turns)\b)/gi, "the egg white")
          .replace(/\bthe egg white will set\b/gi, "the egg white will solidify");
      }
    }
    if (/\b(?:machine learning|classification|classifier)\b/i.test(context)) {
      line = line.replace(/\bthe algorithm by which (future|new|incoming) data will be sorted\b/gi,
        "an algorithm to classify $1 data");
    }
    if (economics.test(context)) {
      line = line
        .replace(/\b(your|our|my) money buys less(?=,|[.!?]|$)/gi, "$1 money has less purchasing power")
        .replace(/\bis (your|our|my) money shrinking,? prices growing\b/gi, "means $1 money loses value and prices rise")
        .replace(/\bspend smart\b/gi, "spend wisely")
        .replace(/\bfinance explainers\b/gi, "videos explaining finance");
    }
    if (knotting.test(context)) {
      line = line
        .replace(/\bfewest (?:amount|number) of steps\b/gi, "fewest steps")
        .replace(/\bwhy (you|we|they) (?:ever )?bothered with\b/gi, "why $1 used")
        .replace(/\b(why you used) the others\b/gi, "$1 other knots")
        .replace(/\b(?:take|bring) (the \{\{\d+\}\}) across the front\b/gi, "wrap $1 across the front of the knot")
        .replace(/\b(?:take|bring) (the \{\{\d+\}\}) around the back\b/gi, "place $1 behind the knot")
        .replace(/\b(?:bring|pass) (the \{\{\d+\}\}) up through\b/gi, "pull $1 upwards through")
        .replace(/\b(knot|tie|loop) looks best when it can breathe a little\b/gi, "$1 looks best when slightly loose")
        .replace(/\b(?:the|your) tie ends up too (short|long)\b/gi, "the tie is too $1 after tying it")
        .replace(/\bhold (the \w+) nice and firmly\b/gi, "hold $1 firmly")
        .replace(/\bcross (the \{\{\d+\}\}) over (the \{\{\d+\}\})(?=\s|[.!]|$)/gi, "place $1 on top of $2")
        .replace(/\baround the back\b/gi, "behind the knot")
        .replace(/\bslide the knot up\b/gi, "push the knot upwards");
    }
    if (optics.test(context)) {
      line = line
        .replace(/\b(short|long) (blue|red|green|violet) (?:light )?waves\b/gi, "$1-wavelength $2 light")
        .replace(/\b(short|long) (?:red|blue|green|violet) ones\b/gi, (match) => match.replace(" ", "-wavelength ").replace(" ones", " light"))
        .replace(/\b(sunlight|white light) is (?:every color|all colou?rs) mixed\b/gi, "$1 is a mixture of all colors")
        .replace(/\b(sunlight|the sun|the sun rays|sun rays) (?:is |are )?(indirectly |directly )?hitting\b/gi, "sunlight shines $2on")
        .replace(/\bwhen hitting (the earth|the ground|the surface)\b/gi, "when shining on $1")
        .replace(/\b(?:the )?sunlight shines on us directly above\b/gi, "the sun is directly overhead,")
        .replace(/\b(?:the sun|it) (?:can |is able to )?send(?:s)? (?:out )?its waves\b/gi, "the sun emits light")
        .replace(/\bits waves(?= (?:reach|to paint|hit|travel))/gi, "its light")
        .replace(/\b(blue|red|green|violet) bounces? all over\b/gi, "$1 light scatters across")
        .replace(/\bcomes at you from everywhere\b/gi, "reaches your eyes from all directions")
        .replace(/\blight crosses so much air that\b/gi, "light travels through so much atmosphere that")
        .replace(/\bthe (blue|red) is scattered\b/gi, "$1 light is scattered");
    }
    if (/\b(look (?:at|down|up|again)|glance|eyes on|back at me)\b/i.test(context) && !/\b(?:files?|storage|backup|database|car|reverse)\b/i.test(context)) {
      if (/\blook down\b/i.test(context)) line = line.replace(/^back up[.!]?$/i, "Look upwards again.");
      line = line
        .replace(/^(?:now )?back (?:at|to) (?=me\b|your\b|the\b)/i, "Look again at ");
    }
    let spoken = line || text;
    // An introduction matching a name in the title, e.g. “Emma Stone here.”
    const intro = text.match(/^((?:[A-Z][a-z]+ ){1,2}[A-Z][a-z]+) here[.!]?$/);
    if (intro && context.indexOf(intro[1]) < context.lastIndexOf(intro[1])
      && !/^(?:The|This|Look|Click|Get|Buy|Find|Start|Visit) /.test(text)) {
      spoken = "I'm " + intro[1] + ".";
    }
    // Give the literal reading priority in physical or culinary contexts.
    const literal = (/\b(eat|eats|ate|eating) \w+ lunch\b/i.test(line)
        && !/\b(business|competitors?|rivals?|market share|competition)\b/i.test(context))
      || (/\bwater under the bridge\b/i.test(line) && /\b(river|flood|water level|boat|flowing)\b/i.test(context))
      || (/\b(miss(?:ed|ing)? the boat|(?:sit|sits|sat|sitting) on the fence)\b/i.test(line) && /\b(dock|ferry|sail|farm|birds?)\b/i.test(context));
    if (!literal) spoken = applyIdioms(spoken).text;
    if (!/\b(web ?page|book|document|browser|website|page \d+)\b/i.test(context)) {
      spoken = spoken.replace(/\bare on the same page\b/gi, "have the same understanding")
        .replace(/\bis on the same page\b/gi, "has the same understanding");
    }
    return /[a-z0-9}]$/i.test(spoken) && spoken.split(" ").length >= 4 ? spoken + "." : spoken;
  }

  function isChinese(target) {
    const fam = family(target);
    return fam === "zh" || fam === "zh-hant" || fam === "yue";
  }

  function escapeRegExp(text) {
    return String(text || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // Legitimate spoken reduplication stays. Machine translation sometimes
  // doubles a function word or a two-character verb: 会会, 开始开始.
  const KEEP_REDUPLICATION = new Set(("看看 试试 想想 听听 说说 走走 坐坐 问问 等等 谈谈 讲讲 写写 读读 玩玩 逛逛 尝尝 摸摸 找找 用用 改改 学学 练练 慢慢 渐渐 刚刚 常常 偏偏 仅仅 悄悄 轻轻 默默 偷偷 明明 往往 纷纷 恰恰 微微 稍稍 略略 爸爸 妈妈 哥哥 姐姐 弟弟 妹妹 爷爷 奶奶 叔叔 阿姨 宝宝 谢谢 星星 人人 天天 年年 处处 事事 时时 哈哈 呵呵 嘿嘿 嘻嘻 咚咚 汪汪 喵喵 猩猩 点点 滴滴 好好 乖乖 远远 近近 早早 晚晚 紧紧 稳稳 重重 狠狠 整整 足足 实实 确确 妥妥 满满 空空 淡淡 浓浓 深深 浅浅 步步 声声 句句 条条 样样 种种 件件 家家 户户 辈辈 代代 岁岁 日日 夜夜 频频 屡屡 连连 缓缓 细细 帮帮 抱抱 亲亲 拍拍 敲敲 摇摇 摆摆 拉拉 推推 歇歇 转转 遛遛 聊聊 唠唠 侃侃 大大 小小 个个 多多 少少 可可 哔哩 源源 息息 津津 勃勃 历历 炯炯 默默 赫赫 彬彬 栩栩 念念 孜孜 拳拳 耿耿 亭亭 袅袅 盈盈 娓娓 喋喋 蠢蠢 跃跃 熠熠 铮铮 朗朗 茫茫 苍苍 泱泱 浩浩 荡荡 滚滚 滔滔 熊熊 皑皑 皎皎 蔚蔚 郁郁 葱葱 姗姗 匆匆 忙忙 茫茫 隐隐 约约 研究 讨论 考虑 收拾 打扮 休息 活动 运动 检查 比较 商量 准备 打算 练习 体验 感受 了解 熟悉 介绍 解释 说明 观察 思考 体会 尝试 复习 预习 整理 清理 打扫 修理 照顾 开心 高兴 快乐 舒服 漂亮 干净 整齐 简单 容易 方便 热闹 暖和 凉快 安静 实在 踏实 认真 仔细").split(" "));
  const KEEP_AABB = new Set(("高高兴兴 清清楚楚 干干净净 明明白白 简简单单 整整齐齐 平平安安 开开心心 认认真真 仔仔细细 安安静静 稳稳当当 顺顺利利 舒舒服服 热热闹闹 隐隐约约 陆陆续续 断断续续 来来回回 进进出出 上上下下 前前后后 里里外外 方方面面 点点滴滴 密密麻麻 零零散散 恍恍惚惚 犹犹豫豫 吞吞吐吐 支支吾吾 大大小小 长长短短 高高低低 深深浅浅 远远近近 早早晚晚 老老实实 踏踏实实 实实在在 兢兢业业 勤勤恳恳 痛痛快快 干干脆脆 彻彻底底 完完全全 清清白白 堂堂正正 大大方方 客客气气 匆匆忙忙 急急忙忙 慌慌张张 马马虎虎 糊糊涂涂 随随便便").split(" "));
  let zhWordSegmenter = null;

  function collapseStutter(text) {
    const raw = String(text || "");
    if (!/[\u3400-\u9fff]/.test(raw)) return raw;
    const preserved = [];
    const masked = raw.replace(/([\u3400-\u9fff])\1([\u3400-\u9fff])\2/g, (all) => {
      if (!KEEP_AABB.has(all)) return all;
      const sentinel = `\uE010${preserved.length}\uE011`;
      preserved.push(all);
      return sentinel;
    });
    // Always collapse 3+ consecutive repetitions of any 1-2 char CJK span.
    let collapsed = masked
      .replace(/([\u3400-\u9fff]{2})\1{2,}/g, (_all, word) => KEEP_REDUPLICATION.has(word) ? word + word : word)
      .replace(/([\u3400-\u9fff])\1{2,}/g, (_all, ch) => KEEP_REDUPLICATION.has(ch + ch) ? ch + ch : ch);
    // For 2x repetition, only collapse identical adjacent word tokens so
    // cross-word junctions (e.g. 美国|国家, 英文|文章, 直接|接触) stay intact.
    if (typeof Intl?.Segmenter === "function") {
      zhWordSegmenter ||= new Intl.Segmenter("zh", { granularity: "word" });
      const parts = [];
      let prev = "";
      for (const { segment } of zhWordSegmenter.segment(collapsed)) {
        const isShortCjk = /^[\u3400-\u9fff]{1,2}$/.test(segment);
        const keep = segment.length === 1
          ? KEEP_REDUPLICATION.has(segment + segment)
          : KEEP_REDUPLICATION.has(segment);
        if (isShortCjk && segment === prev && !keep) continue;
        parts.push(segment);
        prev = segment;
      }
      collapsed = parts.join("");
    }
    return preserved.length
      ? collapsed.replace(/\uE010(\d+)\uE011/g, (_, idx) => preserved[Number(idx)] ?? "")
      : collapsed;
  }

  function cleanChinesePunctuation(value) {
    return String(value || "").trim()
      .replace(/[\t ]+/g, " ")
      .replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g, "$1")
      .replace(/\s*([，。！？：；、])\s*/g, "$1")
      .replace(/([\u3400-\u9fff])\s*([,?!;:])\s*/g, (_, word, mark) =>
        word + ({ ",": "，", "?": "？", "!": "！", ";": "；", ":": "：" })[mark])
      .replace(/([\u3400-\u9fff])\.$/, "$1。");
  }

  function cleanChinese(value) {
    return collapseStutter(cleanChinesePunctuation(value));
  }

  function publishedText(text, target) {
    if (!isChinese(target)) return text;
    // Some manually typeset Chinese captions use spaces in place of commas.
    return cleanChinesePunctuation(text.replace(/([\u3400-\u9fff]{3,}) +(?=但|然而|如果|因此|然后|所以|比如|例如|而且|或者|那么)/g, "$1，"))
      .replace(/(\d)[xX×](?=\d)/g, "$1×")
      .replace(/([\u3400-\u9fff])(?=[A-Za-z0-9])/g, "$1 ")
      .replace(/([A-Za-z0-9%])(?=[\u3400-\u9fff])/g, "$1 ");
  }

  // Keep the displayed formula intact. Speech engines can read “28x28” as
  // a word and “ms” as the English honorific instead of milliseconds.
  function speechText(text, target) {
    if (!isChinese(target)) return text;
    const units = { ms: "毫秒", mhz: "兆赫", ghz: "吉赫", hz: "赫兹", km: "公里", kg: "千克", cm: "厘米", mm: "毫米" };
    return text
      // Spoken transliteration is enough. Both spellings stay on screen.
      .replace(/([\u3400-\u9fff]{1,8}·[\u3400-\u9fff]{1,8})\s*[(（][A-Z][a-z'-]+(?: [A-Z][a-z'-]+){1,3}[)）]/g, "$1")
      .replace(/(^|[^\da-zA-Z])(\d+(?:\.\d+)?)\s*([xX×])\s*(\d+)/g, (match, lead, left, op, right) => {
        if (left === "0" && (op === "x" || op === "X") && /^[0-9a-fA-F]+$/.test(right)) return match;
        return `${lead}${left}乘${right}`;
      })
      .replace(/(\d+(?:\.\d+)?)\s*km\/h\b/gi, "每小时$1公里")
      .replace(/(\d)\s*(ms|mhz|ghz|hz|km|kg|cm|mm)\b/gi, (_, number, unit) => number + units[unit.toLowerCase()])
      .replace(/\bC\+\+(?!\+)/g, "C 加加")
      .replace(/\bROYGBIV\b/g, "红橙黄绿蓝靛紫")
      .replace(/\.ipynb\b/gi, "点 I P Y N B")
      .replace(/\.py\b/gi, "点 P Y")
      .replace(/\bC#(?!#)/g, "C Sharp");
  }

  // Short directions can have less than one second each. Preserve the
  // individual text on screen, but don't ask the voice to stop completely
  // between every command in a single breath.
  function joinSpeech(group, target) {
    if (group.length < 2 || !isChinese(target)) return group.map((row) => row.translated).join(" ");
    return group.map((row, index) => {
      const text = row.translated.trim();
      if (index === group.length - 1 || /[？！?!，、：；…]$/.test(text)) return text;
      return text.replace(/[。.]+$/, "") + "，";
    }).join("");
  }

  // Long machine translations often spend most of a short slot on boilerplate.
  // Prefer shorter equivalents to speeding up the voice. Never truncate the
  // sentence. Keep corrections, protected names and literal mode untouched.
  function fitSpokenChinese(text, row) {
    if (!(row.slot > 0)) return text;
    const visible = restore(text, row.map);
    const units = visible.replace(/[a-zA-Z]{2,}/g, "aa").replace(/\s/g, "").length;
    if (units < 4.8 * row.slot) return text;
    let result = text
      .replace(/(^|[，。！？])如果你想(?:要)?(?=观看|了解|学习|知道|使用|尝试)/g, "$1想")
      .replace(/观看更多/g, "看更多")
      .replace(/(?:想|要)?了解有关([^。！？；，]{1,28}?)的更多信息/g, "想进一步了解$1")
      .replace(/请给(?:这个|本)视频(?:点)?一个赞/g, "请点个赞")
      .replace(/感谢你的观看/g, "感谢观看")
      .replace(/在下一个视频中见/g, "下期见")
      .replace(/(^|[，。！？])这就是为什么([^，。！？]{1,72}?)的原因(?=[，。！？]|$)/g, "$1所以$2")
      .replace(/(我们|你)可以使用(?=[a-zA-Z\u3400-\u9fff{ ])/g, "$1可以用")
      .replace(/以意想不到的方式(改变|更改|变化)/g, "意外$1")
      .replace(/经验丰富的(?=\s*[\w{]*\s*(?:开发人员|开发者|程序员|工程师))/g, "资深")
      .replace(/开发人员/g, "开发者")
      .replace(/另外([一二三四五六七八九十\d]+)个/g, "另$1个")
      .replace(/(添加|插入|打开|创建)一个(?=[A-Za-z{ ])/g, "$1")
      .replace(/并且(?=还可以|还能|可以|能够)/g, "，")
      .replace(/这是一个真正的问题(?=[。！]|$)/g, "这就麻烦了")
      .replace(/(?:在这个时候|此时)，我可以/g, "现在可以")
      .replace(/如果你尝试在(?:此处|这里)([^，。！？]{1,12})，这就麻烦了/g, "这时要是$1，就麻烦了")
      .replace(/当([^，。！？]{1,12}?)变得(恐惧|紧张|兴奋|焦虑|愤怒|慌张)时，/g, "$1感到$2时，")
      .replace(/把([^，。！？]{1,10}?)想象成([^，。！？]{1,12}?)，把([^，。！？]{1,10}?)想象成/g, "把$1想成$2，把$3想成");
    if (row.technical) {
      result = result
        .replace(/，这意味着(?=[^，。！？]{1,20}(?:不会|不必|无需|不能|不需要))/g, "，所以")
        .replace(/(?:同时又是|但它又是)动态类型/g, "又是动态类型")
        .replace(/不需要(?=分号|空格|括号|声明|\{\{)/g, "无需")
        .replace(/如果你使用它们，/g, "如果用了，")
        .replace(/(然后|接着)，我们可能会/g, "$1我们可能会")
        .replace(/并(缩进|换行)另([一二三四五六七八九十\d]+)(个|行)/g, "，再$1$2$3");
    }
    if (row.cooking) {
      result = result
        .replace(/^我要把火调(小|大)[。.]*$/, "调$1火。")
        .replace(/^所以这有点像帮助(翻面|搅拌|脱模|成型|凝固)[。.]*$/, "这样更好$1。")
        .replace(/^把锅铲伸到([^，。]{1,10})下(?:方)?，再翻面/g, "铲到$1下，再翻面")
        .replace(/会随着锅的热量凝固/g, "受热就会凝固")
        .replace(/如果你给它一个戳，它又好又软，这意味着/g, "轻轻一戳，感觉很软，就说明")
        .replace(/那是一个美丽的/g, "这就是漂亮的");
    }
    return result.length < text.length ? result : text;
  }

  function conversational(text, row) {
    if (!row.natural) return text;
    // These edits run on protected text. Names and the user's preferred
    // terminology are inserted only afterwards and cannot be rewritten.
    const startsChinese = (token) => /^[\u3400-\u9fff《“（【]/.test(row.map.find((m) => m.token === token)?.target || "");
    const endsChinese = (token) => /[\u3400-\u9fff》”）】]$/.test(row.map.find((m) => m.token === token)?.target || "");
    let next = cleanChinese(text)
      .replace(/([\u3400-\u9fff]) +(\{\{\d+\}\})/g, (match, prior, token) => startsChinese(token) ? prior + token : match)
      .replace(/(\{\{\d+\}\}) +(?=[\u3400-\u9fff])/g, (match, token) => endsChinese(token) ? token : match)
      .replace(/您/g, "你")
      .replace(/(^|[。！？])但是你知道/g, "$1不过你知道")
      .replace(/(^|[。！？])(?:简而言之|简短版本是|简短的版本是)，?/g, "$1简单来说，")
      .replace(/(^|[。！？])当我们出生时，?/g, "$1刚出生时，")
      .replace(/几乎一切都依赖于他人/g, "几乎事事都得靠别人")
      .replace(/几乎一无所知，几乎事事都得靠别人/g, "几乎什么都不懂，事事都得靠别人")
      .replace(/通过经验来学习/g, "从经验中学习")
      .replace(/从经验中学习和提高我们的技能/g, "从经验中学习，不断提高技能")
      .replace(/每天学习并变得更有能力/g, "不断学习，一天比一天能干")
      .replace(/可以识别图像显示(.{1,8}?)还是(.{1,8}?)的/g, "能分辨图中是$1还是$2的")
      .replace(/识别出(.{1,14}?)的区别/g, "分辨$1")
      .replace(/结合在一起/g, "结合起来")
      .replace(/使(.{1,9}?)能够学习如何完成(?:给定的|特定的|某个)?任务/g, "让$1学会完成任务")
      .replace(/(?:你们好|你好)(女士们|朋友们|各位同学|同学们)/g, "$1好")
      .replace(/可悲的是，/g, "可惜")
      .replace(/再(?:次)?看看/g, "再看")
      .replace(/再次向上看/g, "再抬头")
      .replace(/你在哪里[？?]/g, "你在哪儿？")
      .replace(/(?:让)?我们来?解开(.{1,12}?)的谜团/g, "我们来弄懂$1")
      .replace(/(?:你的|我们的)货币(?:的)?购买力(?:较低|较少|更低|更小)/g, "同样的钱能买到的东西更少了")
      .replace(/(?:你的|我们的)货币会失去价值/g, "钱会贬值")
      .replace(/^(我|他|她|你)在马上[。.]$/, "$1在马背上。")
      .replace(/(?:让)?我们(?:来)?在\s*(\d+)\s*秒内(?:谈论|解释)(?:它|一下|这个问题)?/g, "用 $1 秒讲清楚")
      .replace(/(?:但)?如果他停止使用(.{2,14}?)并(?:切换到|改用)(.{1,16}?)，/g, "如果他把$1换成$2，")
      .replace(/他会闻起来像我/g, "他就和我一个味道")
      .replace(/一种(.{2,16}?)的一个例子是/g, "举个例子，一种$1是")
      .replace(/预测的准确性就越准确/g, "预测也就越准确")
      .replace(/移动应用程序/g, "手机应用")
      .replace(/(关注[^，。！？]{1,28}?)[，,]?\s*以获取更多解释([^，。！？]{1,14}?)的视频/g, "$1，听更多$2讲解")
      .replace(/[，,]?\s*以获取更多(.{1,8}?)的?解释(?:器|视频)/g, "，了解更多$1知识")
      .replace(/可以通过创建(.{2,18}?)来开始使用/g, "可以先创建$1")
      .replace(/无法按下的一个按钮/g, "自己没法按的按钮")
      .replace(/(^|[，。！？、])([\u3400-\u9fff]{4,12})[，、]\2(?=[，。！？、]|$)/g, "$1$2");
    if (row.knotting) {
      next = next.replace(/步数/g, "步骤")
        .replace(/将领带系在脖子上/g, "把领带搭在脖子上")
        .replace(/将(.{1,10}?)悬挂在比(.{1,10}?)低(.{1,8}?)的地方/g, "让$1比$2低$3")
        .replace(/将(.{1,10}?)放在(.{1,10}?)的顶部以制作\s*([A-Z])/g, "把$1搭在$2上，交叉成$3形")
        .replace(/首先在脖子上系上领带，背部朝上/g, "先把领带搭在脖子上，背面朝上")
        .replace(/将(\{\{\d+\}\})包裹在结的前(?:面|部)/g, "把$1从结的前面绕过去")
        .replace(/将(\{\{\d+\}\})拉下时，请确保其居中/g, "往下拉$1时，注意对准中间")
        .replace(/如果系带后领带太(短|长)，则从(\{\{\d+\}\})开始(降低|升高)/g,
          (_, size, end, move) => "如果系好后领带太" + size + "，起手时就把" + end + (move === "降低" ? "放低一点" : "抬高一点"))
        .replace(/(?:并)?尽量不要过度拧紧它/g, "别拉得太紧")
        .replace(/当稍微松动时，([^，。！？]{1,8}结)看起来最好/g, "$1稍微松一点最好看")
        .replace(/(?:并|然后)?通过(?:这个|此)(\{\{\d+\}\})向上(?:传递)?。$/g, "再从$1里向上穿出。")
        .replace(/通过前面的这个环把它塞下来/g, "从前面的圈里向下穿过")
        .replace(/挤压结的底部以获得漂亮的三角形形状/g, "捏住结的底部，整理成三角形")
        .replace(/保持舒适，但不紧/g, "贴紧一点，但别勒得太紧")
        .replace(/用你的另一只手/g, "用另一只手")
        .replace(/并将结向上推/g, "，把结往上推")
        .replace(/从正面带上/g, "从前面绕过来");
    }
    if (row.technical) {
      next = next.replace(/高水平的?(?=(?:解释|编译|编程|语言))/g, "高级")
        .replace(/高级解释性编程语言/g, "高级解释型编程语言")
        .replace(/我们现在使用的语言版本\s*(\d+)/g, "现在用的是这门语言的第 $1 版")
        .replace(/(?:学习代码|学习编码)(?=是因为|，|。|$)/g, "学习编程")
        .replace(/在单行上/g, "在一行里")
        .replace(/，而是动态类型的，因此/g, "，同时又是动态类型，所以")
        .replace(/你可以通过创建(?:一个)?以(.{1,32}?)结尾的文件来创建/g, "创建以$1结尾的文件，就能新建")
        .replace(/严肃的项目/g, "实际项目")
        .replace(/服务器端应用程序/g, "服务端应用")
        .replace(/(?:Web|web) 应用程序/g, "Web 应用")
        .replace(/通常用于使用([^，。]{1,12})构建/g, "常用来借助$1构建")
        .replace(/以其极简主义的(\{\{\d+\}\})而闻名/g, "以$1简洁著称")
        .replace(/低级软件包/g, "底层软件包")
        .replace(/通过将([^，。]{1,12})设置为等于([^，。]{1,12})来创建变量/g, "创建变量时，把$2赋给$1就行")
        .replace(/混淆的隐式行为/g, "容易引起歧义的隐式行为")
        .replace(/在同一位置记录/g, "在原处记录")
        .replace(/易于学习但对于实际项目来说很实用/g, "容易上手，也适合实际项目")
        .replace(/(?:笔记本电脑|笔记本)(?=中，可以在其中执行)/g, "交互式笔记本")
        .replace(/可以在其中执行单个单元/g, "可以逐个运行单元格")
        .replace(/在单行中/g, "在一行里")
        .replace(/代码样本/g, "示例代码")
        .replace(/(\{\{\d+\}\})样本/g, (match, token) =>
          row.map.some((m) => m.token === token && m.target === "代码") ? "示例" + token : match)
        .replace(/程序包管理器/g, "包管理器");
    }
    if (row.optics) {
      next = next.replace(/阳光是所有颜色的混合体/g, "阳光由各种颜色的光混合而成")
        .replace(/空气分子散射短波长的(.光)远远超过长波长的(.光)/g, "空气分子对短波$1的散射，比对长波$2强得多")
        .replace(/这些散射波长是我们的眼睛解释的颜色/g, "不同波长的散射光呈现不同的颜色")
        .replace(/(当太阳|太阳)直接在头顶时/g, "$1在头顶正上方时")
        .replace(/天空画布/g, "天空这块画布")
        .replace(/(阳光|太阳光)间接地照在我们身上/g, "$1斜照下来")
        .replace(/更多波长的颜色可见/g, "我们能看到更多波长的光")
        .replace(/仍然能够发出光线来描绘/g, "仍能用光线描绘")
        .replace(/散射在天空中/g, "在天空中四处散射")
        .replace(/从各个方向到达你的眼睛/g, "从四面八方进入我们的眼睛")
        .replace(/在日落时/g, "日落时")
        .replace(/穿过如此多的大气层，以至于/g, "穿过的大气层更厚，")
        .replace(/(蓝光|红光)(?:首先|先)被散开/g, "$1先被散射掉")
        .replace(/空气最能散射蓝光/g, "空气对蓝光的散射最强");
    }
    if (row.cooking) {
      next = next
        .replace(/(?:煎炸|油炸|炸|煎)(一[只个颗枚])(\{\{\d+\}\})/g, (match, count, token) =>
          row.map.some((m) => m.token === token && /煎.*蛋/.test(m.target)) ? "做" + count + token : match)
        .replace(/(?:我要|我将)(?:为此)?使用/g, "我用")
        .replace(/用中高温/g, "用中大火")
        .replace(/用中低温/g, "用中小火")
        .replace(/，而不是全热/g, "，不用开到最大")
        .replace(/(\{\{\d+\}\})有(\{\{\d+\}\})/g, (match, a, b) =>
          row.map.some((m) => m.token === b && m.target === "乳固体") ? a + "含有" + b : match)
        .replace(/翻转它|把它翻过来/g, "翻面")
        .replace(/(?:将|把)?(?:炉子?|炉灶|灶台)(?:上)?的?(?:火力|热量|温度)(调低|降低|升高|调高)/g,
          (_, move) => /低/.test(move) ? "把火调小" : "把火调大")
        .replace(/(?:降低|减少|调低)(?:炉子?|炉灶|灶台)(?:上)?的?(?:火力|热量|温度)/g, "把火调小")
        .replace(/(?:提高|增加|调高)(?:炉子?|炉灶|灶台)(?:上)?的?(?:火力|热量|温度)/g, "把火调大")
        .replace(/将抹刀滑到/g, "把锅铲伸到")
        .replace(/并将其翻转/g, "，再翻面")
        .replace(/有时你会在这里得到一个有([^，。]{1,10}?)的(鸡蛋|土豆|苹果)/g, "有时$2上会有$1")
        .replace(/如果你现在看([^，。]{1,10})，你会发现/g, "现在看$1，能看到")
        .replace(/在翻转之前更坚固的内部开始凝固/g, "翻面前里面先开始凝固")
        .replace(/你希望翻面前([^，。]{1,14})，因为如果你在此之前尝试翻转，那将是/g, "翻面前要等$1，翻早了就会")
        .replace(/它可能仍然在中间部分未融化/g, "中间可能还没完全化开");
      if (row.stove && /\b(?:shut|turn) it off\b/i.test(row.source)) {
        next = next.replace(/将其关闭|把它关掉/g, "关火");
      }
    }
    if (row.coffee) {
      next = next
        .replace(/一杯(巧克力|蓝莓|香草)?(松饼|羊角面包|牛角包|曲奇|饼干)/g, "一份$1$2")
        .replace(/一(?:种|个)(?=\{\{\d+\}\}(?:咖啡|焦糖|拿铁|卡布奇诺|香草|美式))/g, "一杯")
        .replace(/总额为/g, "一共")
        .replace(/^请一点点。?$/, "来一点就好。");
      if (/^anything to eat/i.test(row.source)) next = next.replace(/^你想要(?:一些|一点)?(?:食物|小吃|点心)吗？$/, "要来点吃的吗？");
    }
    if (/\blet['’]s\b/i.test(row.source)) next = next.replace(/(^|[，。！？])让我们(?:来)?/g, "$1我们来");
    next = next.replace(/我们来吃我们的(早餐|午餐|晚餐)/g, "我们来吃$1");
    if (/\b(?:is|are) on the same page\b/i.test(row.source)) next = next.replace(/每个人都有相同的理解/g, "大家的理解一致");
    if (/\bhere we are\b/i.test(row.source)) next = next.replace(/^我们现在在/, "我们现在就在");
    if (/\b(?:ball|beam|light|ray|stone)\b/i.test(row.source) && /\bfalls? back down\b/i.test(row.source)) {
      next = next.replace(/它就会倒退/g, "它又会落下来");
    }
    if (row.animalSubject) next = next.replace(/他们/g, "它们")
      .replace(/它们((?:会|可以|能)?(?:用|使用))它们的/g, "它们$1");
    if (/\bgarbage[ -]collected\b/i.test(row.source)) next = next.replace(/垃圾收集/g, "自动垃圾回收");
    next = next.replace(/很酷的一点是(?=它们|他们|它|他|她)/g, "有意思的地方是，")
      .replace(/，这很酷。$/, "，挺酷的。");
    return fitSpokenChinese(next, row);
  }

  function numberTokens(text) {
    return String(text || "").normalize("NFKC")
      .replace(/(?<=\d),(?=\d{3}(?!\d))/g, "")
      .replace(/(?<=\d) +%/g, "%")
      .match(/\d+(?:\.\d+)?%?/g) || [];
  }

  function validate(row, raw, target) {
    if (typeof raw !== "string" || !raw.trim() || /[\r\n]/.test(raw.trim())) return "";
    const normalized = raw.trim()
      .replace(/(?<![A-Za-z])XQ\s*([0-9０-９]+)\s*Z(?![A-Za-z])/gi, (token, number) => {
        const cleanNum = String(number).normalize("NFKC");
        return row.map.some(({ token: id }) => id === "{{" + cleanNum + "}}") ? "{{" + cleanNum + "}}" : token;
      })
      .replace(/[{｛]\s*[{｛]\s*([0-9０-９]+)\s*[}｝]\s*[}｝]/g, (_, number) => "{{" + String(number).normalize("NFKC") + "}}");
    const tokens = normalized.match(/\{\{\d+\}\}/g) || [];
    if (row.map.length !== tokens.length || row.map.some(({ token }) => !tokens.includes(token))) return "";
    const spoken = conversational(normalized, row);
    const markers = spoken.match(/\{\{\d+\}\}/g) || [];
    // Fall back to the intact translation if a stylistic edit crossed a
    // protected phrase. Losing a term is worse than a wordier sentence.
    const safe = markers.length === tokens.length && tokens.every((token) => markers.includes(token));
    const zh = isChinese(target);
    const chosen = safe ? spoken : normalized;
    const cleanedCandidate = zh ? collapseStutter(chosen) : chosen;
    const value = restore(cleanedCandidate, row.map).trim();
    if (!value || /[{｛]\s*[{｛]\s*[0-9０-９]+\s*[}｝]\s*[}｝]/.test(value)) return "";
    const unprotected = row.input.replace(/\{\{\d+\}\}/g, "");
    const bare = normalized.replace(/\{\{\d+\}\}/g, "");
    if (zh && !/[\u3400-\u9fff]/.test(bare)
      && (/[a-z]{2,}/.test(unprotected.replace(/\b(?:the|an)\b/gi, "")) || /[A-Z]{2,}\s+[A-Z]{2,}/.test(unprotected))) return "";
    if (zh && row.source === value
      && /[\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]{3,}/.test(row.source)) return "";
    if (!zh && row.source === value
      && (/[a-z]{2,}\s+[a-z]{2,}/i.test(row.source) || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]{4,}/.test(row.source))) return "";
    if (zh) {
      // The subject of an English sentence may move, but a dropped negative
      // can invert an instruction. Ignore protected terms and rhetorical forms.
      if (row.natural && /\b(?:cannot|can't|won't|must not|do(?:es)? not|did not|not required|never)\b/i.test(unprotected)
        && !/\b(?:can't wait|never mind|not only|not just|not necessarily|do not hesitate)\b/i.test(unprotected)
        && !/(?:[不没勿莫无未非甭别]|禁止|避免|可选|省略)/.test(bare)) return "";
      if (row.natural && /\b(?:is|are) not (?:required|necessary|needed|mandatory)\b/i.test(unprotected)
        && !/(?:不(?:再)?(?:需要|用|必|是必|强制)|无需|无须|没(?:有)?必要|可以省略|可选)/.test(bare)) return "";
      const outputNumbers = numberTokens(bare);
      const sourceNumbers = numberTokens(unprotected);
      const hasScaledChinese = /\b(?:thousand|million|billion|trillion)\b/i.test(unprotected) && /[千百千万亿]/.test(bare);
      const hasSpokenPercent = /\bper\s*cent\b|\bpercent(?:age)?\b/i.test(unprotected);
      for (const number of sourceNumbers) {
        // Small numbers often become Chinese words. Protect precision, large
        // quantities and percentages without rejecting "3" -> "三".
        if (number.length < 2) continue;
        let at = outputNumbers.indexOf(number);
        if (at !== -1) {
          outputNumbers.splice(at, 1);
          continue;
        }
        const pct = number.endsWith("%");
        if (!pct && hasSpokenPercent) {
          at = outputNumbers.indexOf(`${number}%`);
          if (at !== -1) {
            outputNumbers.splice(at, 1);
            continue;
          }
          if (/百分之\s*[零一二两三四五六七八九十百千万点\d]+/.test(bare)) continue;
        }
        if (pct && /百分之\s*[零一二两三四五六七八九十百千万点\d]+/.test(bare)) continue;
        // Accept trimmed trailing decimal zeros ("$10.00" -> "10 美元", "12.50%" -> "12.5%").
        const parsed = Number(pct ? number.slice(0, -1) : number);
        if (Number.isFinite(parsed)) {
          at = outputNumbers.findIndex((cand) => {
            const candPct = cand.endsWith("%");
            if (candPct !== pct && !(hasSpokenPercent && !pct && candPct)) return false;
            const candVal = Number(candPct ? cand.slice(0, -1) : cand);
            return Number.isFinite(candVal) && candVal === parsed;
          });
          if (at !== -1) {
            outputNumbers.splice(at, 1);
            continue;
          }
        }
        if (hasScaledChinese && /^\d+(?:\.\d+)?$/.test(number)) continue;
        if (!/^\d+$/.test(number)) return "";
        if (!/[十百千万亿]/.test(bare)) return "";
      }
      if (outputNumbers.some((number) => number.length >= 2 && sourceNumbers.includes(number))) return "";
      return cleanChinesePunctuation(value);
    }
    return value;
  }

  const EN_STOP = new Set("the and this that of you are have with we your how from will there what they hello welcome first here today is for in to it on as be at by or an not can".split(" "));
  const NON_EN_STOP = new Set("der die das und nicht ein eine ich ist wir sie mit den dem des auf für zu von het een van dat niet ook voor met les des une dans pour pas est que los las una para por con del".split(" "));

  function isEnglish(text) {
    const raw = String(text || "");
    const nonSpace = raw.replace(/\s+/g, "");
    if (!nonSpace.length) return false;
    const cjkCount = (nonSpace.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) || []).length;
    if (cjkCount / nonSpace.length > 0.15) return false;
    const words = raw.toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/g) || [];
    if (words.length < 2) return false;
    let enHits = 0;
    let otherHits = 0;
    for (const word of words) {
      if (EN_STOP.has(word) || /^let['’]s$/.test(word)) enHits += 1;
      if (NON_EN_STOP.has(word)) otherHits += 1;
    }
    if (!enHits) return false;
    return enHits > otherHits && (enHits >= 2 || enHits / words.length >= 0.15);
  }

  const ORDINARY_PROPER = new Set("the a an i ok tv us uk and or but this that these those here there what when where how why who which first second third next then now well yes no hello welcome thanks thank please let we you they it he she in on at for with from to of if so as by all some many most each every both one two three four five six seven eight nine ten".split(" "));

  function createSession({ segments, source, target, title = "", glossary = [], style = "natural", local, online }) {
    const pending = new Map();
    const done = new Map();
    const MAX_DONE_CACHE = 800;
    const language = source && source !== "auto" ? source
      : isEnglish(segments.slice(0, 8).map((s) => s.text).join(" ")) ? "en" : "auto";
    const english = family(language) === "en";
    const natural = style === "natural" && english && family(target) === "zh";
    const names = natural ? repeatedNames(segments, title) : [];
    const memory = [];
    let closed = false;

    function containsToken(haystack, token) {
      return new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(token)}(?![A-Za-z0-9])`).test(String(haystack || ""));
    }

    function rememberNames(sourceText, translated) {
      if (!natural || !translated || memory.length >= 64) return;
      const found = String(sourceText || "").match(/\b[A-Z][A-Za-z0-9]{1,}(?:\s+[A-Z][A-Za-z0-9]{1,}){0,3}\b/g) || [];
      for (const name of found) {
        if (memory.length >= 64) break;
        const key = name.toLowerCase();
        if (ORDINARY_PROPER.has(key)) continue;
        if (memory.some((row) => row.source.toLowerCase() === key)) continue;
        if (containsToken(translated, name)) memory.push({ source: name, target: name, auto: true });
      }
    }

    function rememberedFor(text) {
      const targetText = String(text || "");
      return memory.filter((row) => new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(row.source)}(?![A-Za-z0-9])`, "i").test(targetText));
    }

    function prepare(index) {
      const text = segments[index].text.replace(/\s+/g, " ").trim();
      const nearby = segments.slice(Math.max(0, index - 3), index + 3).map((s) => s.text).join(" ");
      const context = title ? title + " " + nearby : nearby;
      // Protect user terms before rewriting idioms or removing fillers.
      const manual = protectLines([text], glossary);
      const remaining = manual.texts[0];
      const auto = natural ? mergeGlossary(topicTerms(context, remaining),
        names.filter((name) => remaining.includes(name.source)).concat(rememberedFor(remaining))) : [];
      const secondary = protectLines([remaining], auto);
      // Keep marker numbers in source order, even when a later user term
      // was protected before a domain term near the start of the sentence.
      const tokens = new Map(manual.maps[0].concat(secondary.maps[0]).map((row) => [row.token, row.target]));
      const map = [];
      const protectedText = secondary.texts[0].replace(/\{\{\d+\}\}/g, (marker) => {
        if (!tokens.has(marker)) return marker;
        const token = "{{" + map.length + "}}";
        map.push({ token, target: tokens.get(marker) });
        return token;
      });
      return {
        index, source: text, map, natural, slot: segments[index].end - segments[index].start,
        knotting: knotting.test(context), technical: programming.test(context), optics: optics.test(context),
        coffee: coffee.test(context), cooking: cooking.test(context) && !roomHeat.test(text),
        stove: /\b(?:stove|burner|heat|flame)\b/i.test(nearby)
          && !/\b(?:oven|blender|mixer|fan|water|tap|microwave|timer|light|phone|camera|music)\b/i.test(nearby),
        animalSubject: /\b(elephants?|dolphins?|giraffes?|whales?|penguins?|zebras?|dinosaurs?)\b/i.test(context)
          && /\b(trunks?|tusks?|flippers?|fins?|fur|paws?|beaks?|tails?|feathers?)\b/i.test(text)
          && !/\b(people|trainers?|keepers?|scientists?|biologists?|hunters?)\b/i.test(text),
        input: natural ? spokenEnglish(protectedText, context) : protectedText,
      };
    }

    function settle(row, text, provider, error = "") {
      const result = { text, provider, error };
      if (text && !closed) {
        if (done.size >= MAX_DONE_CACHE && !done.has(row.index)) {
          const oldest = done.keys().next().value;
          if (oldest !== undefined) done.delete(oldest);
        }
        done.set(row.index, result);
        rememberNames(row.source, text);
      }
      pending.get(row.index)?.resolve(result);
      pending.delete(row.index);
    }

    async function repairClauses(row) {
      if (!/\d|\b(?:not|never|cannot|can't|won't)\b/i.test(row.source) || row.input.length < 40) return "";
      // Long unpunctuated speech sometimes causes a year or quantity to be
      // repeated in place of a duration. Only retry an invalid translation.
      const cuts = [...row.input.matchAll(/[,;]\s+|\s+(?=(?:with the (?:goal|purpose|aim) of|in order to|because|while|but|although|and (?:then|we|it|you|they|if))\b)/gi)]
        .map((match) => match.index + match[0].length)
        .filter((cut) => cut >= 14 && cut <= row.input.length - 12);
      const mid = row.input.length / 2;
      const cut = cuts.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      if (!cut) return "";
      const headRaw = row.input.slice(0, cut).trim().replace(/[,;]$/, "");
      const headPiece = /[.!?]$/.test(headRaw) ? headRaw : `${headRaw}.`;
      const pieces = [headPiece, row.input.slice(cut).trim()];
      const values = [];
      const totalLen = Math.max(1, row.input.length);
      for (const piece of pieces) {
        if (closed) return "";
        const map = row.map.filter((term) => piece.includes(term.token));
        const input = piece.replace(/\{\{(\d+)\}\}/g, "XQ$1Z");
        const pieceSlot = row.slot > 0 ? row.slot * (piece.length / totalLen) : row.slot;
        const value = validate({ ...row, source: piece, input: piece, map, slot: pieceSlot }, await local(input, language), target);
        if (!value) return "";
        values.push(value);
      }
      if (/[？！?!，、；：]$/.test(values[0])) return values[0] + values[1];
      return values[0].replace(/[。.]$/, "") + "，" + values[1];
    }

    async function translateBatch(rows) {
      const missing = [];
      const translateLocal = async (row) => {
        if (closed) return;
        if (natural) Object.assign(row, prepare(row.index));
        if (sameLanguage(language, target)) return settle(row, row.source, "original");
        if (!row.input.replace(/\{\{\d+\}\}/g, "").match(/\p{L}/u)) {
          const restored = restore(row.input, row.map);
          return settle(row, natural ? cleanChinese(restored) : restored, "glossary");
        }
        let value = "";
        try {
          // Chrome collapses newlines. One complete sentence per call keeps
          // each result attached to the right video time.
          const input = row.input.replace(/\{\{(\d+)\}\}/g, "XQ$1Z");
          const raw = await local(input, language);
          if (closed) return;
          value = validate(row, raw, target);
          if (raw && !value && row.map.length && !closed) {
            const retryRaw = await local(row.input, language);
            if (closed) return;
            value = validate(row, retryRaw, target);
          }
          if (raw && !value && !closed && natural) value = await repairClauses(row);
        } catch { /* Try only the missing lines online. */ }
        if (closed) return;
        if (value) settle(row, value, "chrome");
        else missing.push(row);
      };
      if (natural) {
        for (const row of rows) {
          if (closed) return;
          await translateLocal(row);
        }
      } else {
        await Promise.all(rows.map(translateLocal));
      }
      if (!missing.length || closed) return;
      missing.sort((a, b) => a.index - b.index);
      if (natural) missing.forEach((row) => Object.assign(row, prepare(row.index)));
      const response = await online(missing.map((row) => row.input).join("\n"), language);
      if (closed) return;
      const parts = String(response || "").trim().split(/\r?\n/);
      const unmatched = [];
      for (const [offset, row] of missing.entries()) {
        const value = parts.length === missing.length ? validate(row, parts[offset], target) : "";
        if (value) settle(row, value, "google");
        else unmatched.push(row);
      }
      for (const row of unmatched) {
        if (closed) break;
        let value = "";
        let retryError = "";
        if (missing.length > 1) {
          try {
            const single = await online(row.input, language);
            if (closed) break;
            value = validate(row, single, target);
          } catch (error) {
            retryError = error?.message || "翻译暂不可用";
          }
        }
        settle(row, value, "google", value ? "" : (retryError || "译文校验未通过，已保留原声"));
      }
    }

    function get(index) {
      if (closed || !segments[index]) return Promise.resolve(null);
      if (done.has(index)) return Promise.resolve(done.get(index));
      if (pending.has(index)) return pending.get(index).promise;
      const rows = [];
      for (let i = index; i < Math.min(segments.length, index + 4); i++) {
        if (done.has(i) || pending.has(i)) continue;
        const row = prepare(i);
        let resolve;
        const promise = new Promise((finish) => { resolve = finish; });
        pending.set(i, { promise, resolve });
        rows.push(row);
      }
      const result = pending.get(index).promise;
      translateBatch(rows).catch((error) => {
        for (const row of rows) {
          if (pending.has(row.index)) settle(row, "", "", error?.message || "翻译暂不可用");
        }
      });
      return result;
    }

    function close() {
      closed = true;
      for (const item of pending.values()) item.resolve(null);
      pending.clear();
      done.clear();
    }

    return { get, close, memory: () => memory.slice() };
  }

  root.TingyiDubbing = { createSession, validate, spokenEnglish, cleanChinese, collapseStutter, publishedText, speechText, joinSpeech, topicTerms };
})(globalThis);

(function (root) {
  const { mergeGlossary, protectLines, applyIdioms, restore } = root.TingyiTranslate;
  const { sameLanguage, family } = root.TingyiLang;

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
    [/\b(fishing (?:pole|line|rod)|river|creek|waterfront|lakeside)\b/i, { bank: "岸边" }],
    [/\b(baking|oven|flour|recipe|mixing bowl|whisk)\b/i, {
      batter: "面糊", "baking powder": "泡打粉", "baking soda": "小苏打", "heavy cream": "淡奶油",
    }],
    [/\b(stock market|equities|stock price|shareholders?|stock exchange|dividends?)\b/i, {
      "market cap": "市值", "shares": "股份", "portfolio": "投资组合", "earnings per share": "每股收益",
    }],
  ];

  function topicTerms(context, text) {
    const rows = [];
    const lower = text.toLowerCase();
    for (const [signal, terms] of subjects) {
      if (!signal.test(context)) continue;
      for (const [source, target] of Object.entries(terms)) {
        if (source === "state" && /\bstate (?:of|department|university|government)\b/i.test(text)) continue;
        if (source === "weight" && /\b(lose|gain|body|pounds?|kg|kilograms?)\b/i.test(text)) continue;
        if (source === "attention" && /\b(?:pay|draw|bring|your|my|our) attention\b/i.test(text)) continue;
        if (source === "bank" && /\b(money|account|credit|bank of|bank on|bank card|loan|cash)\b/i.test(text)) continue;
        if (source === "shares" && !/\b(shares of|stock|buys?|sells?|sold|own|bought|company|market|\d+)\b/i.test(text)) continue;
        if (source === "player" && /\b(players?|basketball|football|tennis|gamer?|sport)\b/i.test(text.replace(/\bplayer\b/gi, ""))) continue;
        if (source === "code" && /\b(zip|postal|dress|promo|discount|qr|area|verification) code\b/i.test(text)) continue;
        if (source === "function" && /\b(?:to function|function as|function of|will function)\b/i.test(text)) continue;
        if (/^promises?$/.test(source) && /\b(i|we|they|you|my|your|his|her|a broken) promises?\b/i.test(text)) continue;
        if ((source === "trunk" || source === "trunks") && /\b(car|luggage|tree|suitcase|swimming)\b/i.test(text)) continue;
        if (lower.includes(source)) rows.push({ source, target, auto: true });
      }
    }
    return rows;
  }

  // Only preserve distinctive names seen in different cues. Ordinary
  // sentence-initial capitals and phrases in all-caps are not brand names.
  function repeatedNames(segments) {
    const counts = new Map();
    for (const segment of segments) {
      const names = segment.text.match(/\b(?:[a-z]+[A-Z][A-Za-z\d]*|[A-Z][a-z]+[A-Z][A-Za-z\d]*|[A-Za-z][\w-]*\.(?:js|ts|py))\b/g);
      for (const name of new Set(names || [])) {
        if (name.length >= 4 && name.length <= 36) counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return [...counts].filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1]).slice(0, 36)
      .map(([name]) => ({ source: name, target: name, auto: true }));
  }

  function technicalSpeech(text) {
    // Restore common compound modifiers stripped by automated captions.
    // E.g. “just in time compiled” is not about finishing work on time.
    return text
      .replace(/\b(high|low) level(?= (?:language|programming|single|multi|abstraction|interface|API|code))/gi, "$1-level")
      .replace(/\b(single|multi) threaded\b/gi, "$1-threaded")
      .replace(/\b(multi) paradigm\b/gi, "$1-paradigm")
      .replace(/\b(garbage) collected\b/gi, "$1-collected")
      .replace(/\bjust in time (?=compil)/gi, "just-in-time ")
      .replace(/\b(object|event) (oriented|driven)\b/gi, "$1-$2")
      .replace(/\b(non) (blocking)\b/gi, "$1-$2")
      .replace(/\b(easy|hard) to (learn|use|read)(?= (?:programming |scripting )?(?:language|framework|library|tool|API|code))/gi, "$1-to-$2")
      .replace(/\b((?:high|low)-level|(?:single|multi)-threaded|garbage-collected|compiled|interpreted|[\w]+-based) (?=(?:single-threaded|multi-threaded|garbage-collected|interpreted|compiled|[\w]+-based|multi-paradigm|object-oriented)\b)/gi, "$1, ")
      .replace(/^([a-z][a-z0-9+#.]{1,30}) (an? )(?=(?:high-level|low-level|object-oriented|statically|dynamically|general-purpose|single-threaded)\b)/i, "$1 is $2");
  }

  function spokenEnglish(text, context = text) {
    let line = text
      .replace(/(^|[\s,])(?:um+|uh+|erm+|uhm+)[, ]+/gi, "$1")
      .replace(/\b(really|very|quite|so)(?:(?:\.{2,}|…|,)?\s+\1\b)+/gi, "very")
      .replace(/\b(I|you|we|they|he|she|it|the|to|and|but)(?:(?:\.{2,}|…|,|-)\s+\1\b)+/gi, "$1")
      .replace(/^(?:all right|okay|right),\s+so\s+(?=\w)/i, "")
      .replace(/^here we are,?\s+(?=(?:in|on|at|by|near|outside|next to|inside)\b)/i, "We're now ")
      .replace(/^(?:so,? )?what we're (?:going to|gonna) do (?:here )?is (?:to )?/i, "We'll ")
      .replace(/^(?:so,? )?what (I|we) want to do (?:here )?is (?:to )?/i, "$1 want to ")
      .replace(/^(?:and |so )?that['’]s (?:pretty much |almost )?all (?:there is to say|I have to say|there is to it)(?=[.!,]|$)/i, "That's pretty much it")
      .replace(/\b(I['’]m|you['’]re|we['’]re|they['’]re|it['’]s|he['’]s|she['’]s) gonna\b/gi, "$1 going to")
      .replace(/\b(I|you|we|they) wanna\b/gi, "$1 want to")
      .replace(/\blet['’]s go ahead and\b/gi, "let's")
      .replace(/\bgoing to go ahead and\b/gi, "going to")
      .replace(/\btake the gradient of\b/gi, "compute the gradient of")
      .replace(/\bkill(s|ing)? (the|your|my) battery\b/gi, "drain$1 $2 battery")
      .replace(/\bpick (things|objects) up with\b/gi, "lift $1 with")
      .replace(/\b(?:walk|talk) you through\b/gi, "explain step by step")
      .replace(/\bget the hang of\b/gi, "learn how to use")
      .replace(/\bbreak (it|this|that) down(?=[.!?,]|$)/gi, "explain $1 step by step")
      .replace(/\s+/g, " ").trim();
    if (/\b(?:programming|JavaScript|Python|TypeScript|compiler|compiled|runtime|source code|scripting language)\b/i.test(context)) {
      line = technicalSpeech(line);
    }
    let spoken = line || text;
    // Give the literal reading priority in physical or culinary contexts.
    const literal = (/\b(eat|eats|ate|eating) \w+ lunch\b/i.test(line)
        && !/\b(business|competitors?|rivals?|market share|competition)\b/i.test(context))
      || (/\bwater under the bridge\b/i.test(line) && /\b(river|flood|water level|boat|flowing)\b/i.test(context))
      || (/\b(miss(?:ed|ing)? the boat|sat on the fence)\b/i.test(line) && /\b(dock|ferry|sail|farm|birds?)\b/i.test(context));
    if (!literal) spoken = applyIdioms(spoken).text;
    if (!/\b(web ?page|book|document|browser|website|page \d+)\b/i.test(context)) {
      spoken = spoken.replace(/\bare on the same page\b/gi, "have the same understanding")
        .replace(/\bis on the same page\b/gi, "has the same understanding");
    }
    return /[a-z0-9]$/i.test(spoken) && spoken.split(" ").length >= 4 ? spoken + "." : spoken;
  }

  function cleanChinese(value) {
    return value.trim()
      .replace(/[\t ]+/g, " ")
      .replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g, "$1")
      .replace(/\s*([，。！？：；、])\s*/g, "$1")
      .replace(/([\u3400-\u9fff])\s*([,?!;:])\s*/g, (_, word, mark) =>
        word + ({ ",": "，", "?": "？", "!": "！", ";": "；", ":": "：" })[mark])
      .replace(/([\u3400-\u9fff])\.$/, "$1。");
  }

  function publishedText(text, target) {
    if (family(target) !== "zh") return text;
    // Some manually typeset Chinese captions use spaces in place of commas.
    return cleanChinese(text.replace(/([\u3400-\u9fff]{3,}) +(?=但|然而|如果|因此|然后|所以|比如|例如|而且|或者|那么)/g, "$1，"))
      .replace(/(\d)[xX×](?=\d)/g, "$1×")
      .replace(/([\u3400-\u9fff])(?=[A-Za-z0-9])/g, "$1 ")
      .replace(/([A-Za-z0-9%])(?=[\u3400-\u9fff])/g, "$1 ");
  }

  // Keep the displayed formula intact. Speech engines can read “28x28” as
  // a word and “ms” as the English honorific instead of milliseconds.
  function speechText(text, target) {
    if (family(target) !== "zh") return text;
    const units = { ms: "毫秒", MHz: "兆赫", GHz: "吉赫", Hz: "赫兹", km: "公里", kg: "千克", cm: "厘米", mm: "毫米" };
    return text
      .replace(/(\d)\s*[xX×]\s*(?=\d)/g, "$1乘")
      .replace(/(\d+(?:\.\d+)?)\s*km\/h\b/gi, "每小时$1公里")
      .replace(/(\d)\s*(ms|MHz|GHz|Hz|km|kg|cm|mm)\b/g, (_, number, unit) => number + units[unit])
      .replace(/\bC\+\+(?!\+)/g, "C 加加")
      .replace(/\bC#(?!#)/g, "C Sharp");
  }

  function conversational(text, row) {
    if (!row.natural) return text;
    let next = text;
    if (/\blet['’]s\b/i.test(row.source)) next = next.replace(/(^|[，。！？])让我们(?:来)?/g, "$1我们来");
    next = next.replace(/我们来吃我们的(早餐|午餐|晚餐)/g, "我们来吃$1");
    if (/\b(?:is|are) on the same page\b/i.test(row.source)) next = next.replace(/每个人都有相同的理解/g, "大家的理解一致");
    if (/\bhere we are\b/i.test(row.source)) next = next.replace(/^我们现在在/, "我们现在就在");
    if (row.animalSubject) next = next.replace(/他们/g, "它们")
      .replace(/它们((?:会|可以|能)?(?:用|使用))它们的/g, "它们$1");
    if (/\bgarbage[ -]collected\b/i.test(row.source)) next = next.replace(/垃圾收集/g, "自动垃圾回收");
    next = next.replace(/很酷的一点是(?=它们|他们|它|他|她)/g, "有意思的地方是，")
      .replace(/，这很酷。$/, "，挺酷的。");
    return next;
  }

  function numberTokens(text) {
    return text.normalize("NFKC").replace(/(?<=\d)[, ](?=\d{3}\b)/g, "")
      .replace(/(?<=\d) +%/g, "%").match(/\d+(?:\.\d+)?%?/g) || [];
  }

  function validate(row, raw, target) {
    if (typeof raw !== "string" || !raw.trim() || /[\r\n]/.test(raw.trim())) return "";
    const normalized = raw.trim()
      .replace(/\bXQ(\d+)Z\b/gi, (token, number) =>
        row.map.some(({ token: id }) => id === "{{" + number + "}}") ? "{{" + number + "}}" : token)
      .replace(/[{｛]\s*[{｛]\s*(\d+)\s*[}｝]\s*[}｝]/g, "{{$1}}");
    const tokens = normalized.match(/\{\{\d+\}\}/g) || [];
    if (row.map.length !== tokens.length || row.map.some(({ token }) => !tokens.includes(token))) return "";
    const value = restore(conversational(normalized, row), row.map).trim();
    if (!value || /[{｛]{2}|[}｝]{2}/.test(value)) return "";
    const zh = family(target) === "zh" || family(target) === "zh-hant";
    const unprotected = row.input.replace(/\{\{\d+\}\}/g, "");
    const bare = normalized.replace(/\{\{\d+\}\}/g, "");
    if (zh && !/[\u3400-\u9fff]/.test(bare)
      && (/[a-z]{2,}/.test(unprotected.replace(/\b(?:the|an)\b/gi, "")) || /[A-Z]{2,}\s+[A-Z]{2,}/.test(unprotected))) return "";
    if (!zh && row.source === value && /[a-z]{2,}\s+[a-z]{2,}/i.test(row.source)) return "";
    if (zh) {
      const outputNumbers = numberTokens(bare);
      const sourceNumbers = numberTokens(unprotected);
      for (const number of sourceNumbers) {
        // Small numbers often become Chinese words. Protect precision, large
        // quantities and percentages without rejecting "3" -> "三".
        if (number.length < 2) continue;
        const at = outputNumbers.indexOf(number);
        if (at === -1 && !/^\d+$/.test(number)) return "";
        if (at === -1 && !/[十百千万亿]/.test(bare)) return "";
        if (at !== -1) outputNumbers.splice(at, 1);
      }
      if (outputNumbers.some((number) => number.length >= 2 && sourceNumbers.includes(number))) return "";
      return cleanChinese(value);
    }
    return value;
  }

  function isEnglish(text) {
    return /\b(?:the|and|this|that|of|you|are|have|with|we|your|how|from|will|let['’]s|there|what|they|hello|welcome|first|here|today)\b/i.test(text)
      && !/[\u3040-\u30ff\u3400-\u9fff]/.test(text);
  }

  function createSession({ segments, source, target, glossary = [], style = "natural", local, online }) {
    const pending = new Map();
    const done = new Map();
    const language = source && source !== "auto" ? source
      : isEnglish(segments.slice(0, 8).map((s) => s.text).join(" ")) ? "en" : "auto";
    const english = family(language) === "en";
    const natural = style === "natural" && english && family(target) === "zh";
    const names = natural ? repeatedNames(segments) : [];
    let closed = false;

    function prepare(index) {
      const text = segments[index].text.replace(/\s+/g, " ").trim();
      const context = segments.slice(Math.max(0, index - 3), index + 3).map((s) => s.text).join(" ");
      // Protect user terms before rewriting idioms or removing fillers.
      const manual = protectLines([text], glossary);
      const remaining = manual.texts[0];
      const auto = natural ? mergeGlossary(topicTerms(context, remaining),
        names.filter((name) => remaining.includes(name.source))) : [];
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
        index, source: text, map, natural,
        animalSubject: /\b(elephants?|dolphins?|giraffes?|whales?|penguins?|zebras?|dinosaurs?)\b/i.test(context)
          && /\b(trunks?|tusks?|flippers?|fins?|fur|paws?|beaks?|tails?|feathers?)\b/i.test(text)
          && !/\b(people|trainers?|keepers?|scientists?|biologists?|hunters?)\b/i.test(text),
        input: natural ? spokenEnglish(protectedText, context) : protectedText,
      };
    }

    function settle(row, text, provider, error = "") {
      const result = { text, provider, error };
      if (text && !closed) done.set(row.index, result);
      pending.get(row.index)?.resolve(result);
      pending.delete(row.index);
    }

    async function repairClauses(row) {
      if (!/\d/.test(row.source) || row.input.length < 40) return "";
      // Long unpunctuated speech sometimes causes a year or quantity to be
      // repeated in place of a duration. Only retry an invalid translation.
      const cuts = [...row.input.matchAll(/[,;]\s+|\s+(?=(?:with the (?:goal|purpose|aim) of|in order to|because|while|but|although|and (?:then|we|it|you|they))\b)/gi)]
        .map((match) => match.index + match[0].length)
        .filter((cut) => cut >= 14 && cut <= row.input.length - 12);
      const mid = row.input.length / 2;
      const cut = cuts.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      if (!cut) return "";
      const pieces = [row.input.slice(0, cut).trim().replace(/[,;]$/, "") + ".", row.input.slice(cut).trim()];
      const values = [];
      for (const piece of pieces) {
        if (closed) return "";
        const map = row.map.filter((term) => piece.includes(term.token));
        const input = piece.replace(/\{\{(\d+)\}\}/g, "XQ$1Z");
        const value = validate({ ...row, input: piece, map }, await local(input, language), target);
        if (!value) return "";
        values.push(value);
      }
      return values[0].replace(/[。.]$/, "") + "，" + values[1];
    }

    async function translateBatch(rows) {
      const missing = [];
      await Promise.all(rows.map(async (row) => {
        if (sameLanguage(language, target)) return settle(row, row.source, "original");
        if (!row.input.replace(/\{\{\d+\}\}/g, "").match(/\p{L}/u)) {
          return settle(row, restore(row.input, row.map), "glossary");
        }
        let value = "";
        try {
          // Chrome collapses newlines. One complete sentence per call keeps
          // each result attached to the right video time.
          const input = row.input.replace(/\{\{(\d+)\}\}/g, "XQ$1Z");
          const raw = await local(input, language);
          value = validate(row, raw, target);
          if (raw && !value && row.map.length && !closed) {
            value = validate(row, await local(row.input, language), target);
          }
          if (raw && !value && !closed && natural) value = await repairClauses(row);
        } catch { /* Try only the missing lines online. */ }
        if (closed) return;
        if (value) settle(row, value, "chrome");
        else missing.push(row);
      }));
      if (!missing.length || closed) return;
      missing.sort((a, b) => a.index - b.index);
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
        const value = missing.length > 1 ? validate(row, await online(row.input, language), target) : "";
        settle(row, value, "google", value ? "" : "译文校验未通过，已保留原声");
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

    return { get, close };
  }

  root.TingyiDubbing = { createSession, validate, spokenEnglish, cleanChinese, publishedText, speechText, topicTerms };
})(globalThis);

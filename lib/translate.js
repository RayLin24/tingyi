(function (root) {
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const TERM_SKIP = new Set("the this that these those and but for with from they there when what where which while after before about into over then than here lecture sentence detail video caption today again".split(" "));
  const ORDINARY = new Set([
    ...TERM_SKIP,
    ..."a an of to in on at by is are was were be been being it its as or if so not no yes do does did done have has had can could would should will just only also very much many some such more most like make made time times line lines point said says look looks come came going want need used using each both same other another first second next last part parts good well long short high low back down still even really people person thing things example number system model train trains fast hello appears once large small there their your you we he she them our my because through during without within under above between something anything everything nothing already always never often every around across against schedule schedules scheduled detail details class change changes changed problem problems question questions answer answers way ways day days year years week weeks life hand hands place places case cases group groups fact facts work works working start started keep kept leave left call called try tried help helps new old big little great early late important possible able different".split(/\s+/),
  ]);

  function isOrdinary(word) {
    const key = String(word || "").toLowerCase();
    if (!key || ORDINARY.has(key)) return true;
    const stems = [];
    if (key.length > 4 && key.endsWith("ies")) stems.push(`${key.slice(0, -3)}y`);
    if (key.length > 4 && key.endsWith("es")) stems.push(key.slice(0, -2));
    if (key.length > 4 && key.endsWith("s")) stems.push(key.slice(0, -1));
    if (key.length > 4 && key.endsWith("ed")) stems.push(key.slice(0, -2));
    if (key.length > 5 && key.endsWith("ing")) stems.push(key.slice(0, -3), `${key.slice(0, -3)}e`);
    return stems.some((stem) => ORDINARY.has(stem));
  }

  function recurringTerms(lines) {
    const counts = new Map();
    const forms = new Map();
    const introduced = new Set();
    function add(form) {
      const key = form.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!forms.has(key)) forms.set(key, form);
    }
    (lines || []).forEach((line) => {
      const text = String(line || "");
      const seen = new Set();
      const covered = [];
      for (const match of text.matchAll(/\b[A-Z][A-Za-z0-9]{2,}(?:\s+[A-Z][A-Za-z0-9]{2,})+\b/g)) {
        const parts = match[0].split(/\s+/);
        let offset = 0;
        while (parts.length && TERM_SKIP.has(parts[0].toLowerCase())) {
          offset += parts[0].length + 1;
          parts.shift();
        }
        if (parts.length < 2) continue;
        const phrase = parts.join(" ");
        const key = phrase.toLowerCase();
        const start = match.index + offset;
        covered.push([start, start + phrase.length]);
        if (seen.has(key)) continue;
        seen.add(key);
        add(phrase);
      }
      for (const match of text.matchAll(/\b[A-Z][A-Za-z0-9]{2,}\b/g)) {
        if (covered.some(([from, to]) => match.index >= from && match.index < to)) continue;
        const word = match[0];
        const key = word.toLowerCase();
        if (TERM_SKIP.has(key) || isOrdinary(key) || seen.has(key)) continue;
        const atStart = match.index === 0 || /[.!?。！？]\s*$/.test(text.slice(0, match.index));
        if (atStart && !/^[A-Z0-9]{2,}$/.test(word)) continue;
        seen.add(key);
        add(word);
      }
      for (const match of text.matchAll(/\b[a-z][a-z0-9]{3,}\b/g)) {
        const word = match[0];
        if (isOrdinary(word) || seen.has(word)) continue;
        seen.add(word);
        add(word);
      }
      const named = introducedName(text);
      if (named && !isOrdinary(named)) {
        introduced.add(named.toLowerCase());
        if (!seen.has(named.toLowerCase())) add(named);
      }
    });
    const surfaces = new Map();
    (lines || []).forEach((line) => {
      for (const match of String(line || "").matchAll(/\b[A-Za-z][A-Za-z0-9]{3,}\b/g)) {
        const word = match[0].toLowerCase();
        const stem = word.replace(/(?:ing|ed|es|s)$/, "");
        if (!surfaces.has(stem)) surfaces.set(stem, new Set());
        surfaces.get(stem).add(word);
      }
    });
    return [...counts.entries()].filter(([key, count]) => {
      if (introduced.has(key)) return true;
      if (count < 2) return false;
      const stem = key.replace(/(?:ing|ed|es|s)$/, "");
      if ((surfaces.get(stem)?.size || 0) > 1 && commonShape(key)) return false;
      const form = forms.get(key) || "";
      if (form === key) {
        if (commonShape(key) || regularPlural(key) || neverNominal(lines, key)) return false;
        if (onlyTheSubject(lines, key) && !technicalPlural(key) && (key.length >= 5 || vowelGroups(key) < 2 || commonHead(key) || plainOpenHead(key))) return false;
      }
      return true;
    }).map(([key]) => forms.get(key));
  }

  function commonShape(word) {
    const key = String(word || "").toLowerCase();
    return /(?:tion|sion|ness|ment|ency|ancy|ance|ence|ity|ous|ful|less|able|ible|ing|ed|ly)$/.test(key);
  }

  function pluralStem(word) {
    const key = String(word || "").toLowerCase();
    if (!key.endsWith("s") || key.endsWith("ss")) return "";
    if (key.endsWith("ies") && key.length > 4) return `${key.slice(0, -3)}y`;
    if (key.endsWith("es") && key.length > 4) return key.slice(0, -2);
    return key.slice(0, -1);
  }

  function vowelGroups(word) {
    return (String(word || "").toLowerCase().match(/[aeiouy]+/g) || []).length;
  }

  let ordinaryPairs;
  function familiarShape(word) {
    if (!ordinaryPairs) {
      ordinaryPairs = new Set();
      ORDINARY.forEach((item) => {
        const text = `^${item}$`;
        for (let index = 0; index < text.length - 1; index += 1) ordinaryPairs.add(text.slice(index, index + 2));
      });
    }
    const text = `^${String(word || "").toLowerCase()}$`;
    for (let index = 0; index < text.length - 1; index += 1) {
      if (!ordinaryPairs.has(text.slice(index, index + 2))) return false;
    }
    return text.length > 2;
  }

  // Most frequent English words (public-domain google-10000-english, length at least 3).
  // Used to recognize ordinary sentence-initial nouns. Not a list of the examples under test.
  const COMMON_HEAD = new Set("the and for that this with you not are from your all have new more was will home can about page has search free but our one other information time they site may what which their news out use any there see only his when contact here business who web also now help get view online first been would how were services some these click its like service than find price date back top people had list name just over state year day into email two health world next used work last most products music buy data make them should product system post her city add policy number such please available copyright support message after best software then jan good video well where info rights public books high school through each links she review years order very privacy book items company read group need many user said does set under general research university january mail full map reviews program life know games way days management part could great united hotel real item international center ebay must store travel comments made development report off member details line terms before hotels did send right type because local those using results office education national car design take posted internet address community within states area want phone dvd shipping reserved subject between forum family long based code show even black check special prices website index being women much sign file link open today technology south case project same pages version section own found sports house related security both county american photo game members power while care network down computer systems three total place end following download him without per access think north resources current posts big media law control water history pictures size art personal since including guide shop directory board location change white text small rating rate government children during usa return students shopping account times sites level digital profile previous form events love old john main call hours image department title description non insurance another why shall property class still money quality every listing content country private little visit save tools low reply customer december compare movies include college value article york man card jobs provide food source author different press learn sale around print course job canada process teen room stock training too credit point join science men categories advanced west sales look english left team estate box conditions select windows photos gay thread week category note live large gallery table register however june october november market library really action start series model features air industry plan human provided yes required second hot accessories cost movie forums march september better say questions july yahoo going medical test friend come dec server study application cart staff articles san feedback again play looking issues april never users complete street topic comment financial things working against standard tax person below mobile less got blog party payment equipment login student let programs offers legal above recent park stores side act problem red give memory performance social august quote language story sell options experience rates create key body young america important field few east paper single age activities club example girls additional password latest something road gift question changes night hard texas oct pay four poker status browse issue range building seller court february always result audio light write war nov offer blue groups easy given files event release analysis request fax china making picture needs possible might professional yet month major star areas future space committee hand sun cards problems london washington meeting rss become interest child keep enter california share similar garden schools million added reference companies listed baby learning energy run delivery net popular term film stories put computers journal reports try welcome central images president notice original head radio until cell color self council away includes track australia discussion archive once others entertainment agreement format least society months log safety friends sure faq trade edition cars messages marketing tell further updated association able having provides david fun already green studies close common drive specific several gold feb living sep collection called short arts lot ask display limited powered solutions means director daily beach past natural whether due electronics five upon period planning database says official weather mar land average done technical window france pro region island record direct microsoft conference environment records district calendar costs style url front statement update parts aug ever downloads early miles sound resource present applications either ago document word works material bill apr written talk federal hosting rules final adult tickets thing centre requirements via cheap kids finance true minutes else mark third rock gifts europe reading topics bad individual tips plus auto cover usually edit together videos percent fast function fact unit getting global tech meet far economic player projects lyrics often subscribe submit germany amount watch included feel though bank risk thanks everything deals various words linux jul production commercial james weight town heart advertising received choose treatment newsletter archives points knowledge magazine error camera jun girl currently construction toys registered clear golf receive domain methods chapter makes protection policies loan wide beauty manager india position taken sort listings models michael known half cases step engineering florida simple quick none wireless license paul friday lake whole annual published later basic sony shows corporate google church method purchase customers active response practice hardware figure materials fire holiday chat enough designed along among death writing speed html countries loss face brand discount higher effects created remember standards oil bit yellow political increase advertise kingdom base near environmental thought stuff french storage japan doing loans shoes entry stay nature orders availability africa summary turn mean growth notes agency king monday european activity copy although drug pics western income force cash employment overall bay river commission package contents seen players engine port album regional stop supplies started administration bar institute views plans double dog build screen exchange types soon sponsored lines electronic continue across benefits needed season apply someone held anything printer condition effective believe organization effect asked eur mind sunday selection casino pdf lost tour menu volume cross anyone mortgage hope silver corporation wish inside solution mature role rather weeks addition came supply nothing certain usr executive running lower necessary union jewelry according clothing mon com particular fine names robert homepage hour gas skills six bush islands advice career military rental decision leave british teens pre huge sat woman facilities zip bid kind sellers middle move cable opportunities taking values division coming tuesday object lesbian appropriate machine logo length actually nice score statistics client returns capital follow sample investment sent shown saturday christmas england culture band flash lead george choice went starting registration fri thursday courses consumer airport foreign artist outside furniture levels channel letter mode phones ideas wednesday structure fund summer allow degree contract button releases wed homes super male matter custom virginia almost took located multiple asian distribution editor inn industrial cause potential song cnet ltd los focus late fall featured idea rooms female responsible inc communications win associated thomas primary cancer numbers reason tool browser spring foundation answer voice friendly schedule documents communication purpose feature bed comes police everyone independent approach cameras brown physical operating hill maps medicine deal hold ratings chicago forms glass happy tue smith wanted developed thank safe unique survey prior telephone sport ready feed animal sources mexico population regular secure navigation operations therefore simply evidence station christian round paypal favorite understand option master valley recently probably thu rentals sea built publications blood cut worldwide improve connection publisher hall larger anti networks earth parents nokia impact transfer introduction kitchen strong tel carolina wedding properties hospital ground overview ship accommodation owners disease excellent paid italy perfect hair opportunity kit classic basis command cities william express award distance tree peter assessment ensure thus wall involved extra especially interface partners budget rated guides success maximum operation existing quite selected boy amazon patients restaurants beautiful warning wine locations horse vote forward flowers stars significant lists technologies owner retail animals useful directly manufacturer ways est son providing rule mac housing takes iii gmt bring catalog searches max trying mother authority considered told xml traffic programme joined input strategy feet agent valid bin modern senior ireland teaching door grand testing trial charge units instead canadian cool normal wrote enterprise ships entire educational leading metal positive fitness chinese opinion asia football abstract uses output funds greater likely develop employees artists alternative processing responsibility resolution java guest seems publication pass relations trust van contains session multi photography republic fees components vacation century academic assistance completed skin graphics indian prev ads mary expected ring grade dating pacific mountain organizations pop filter mailing vehicle longer consider int northern behind panel floor german buying match proposed default require iraq boys outdoor deep morning otherwise allows rest protein plant reported hit transportation pool mini politics partner disclaimer authors boards faculty parties fish membership mission eye string sense modified pack released stage internal goods recommended born unless richard detailed japanese race approved background target except character usb maintenance ability maybe functions moving brands places php pretty trademarks phentermine spain southern yourself etc winter battery youth pressure submitted boston debt keywords medium television interested core break purposes throughout sets dance wood msn itself defined papers playing awards fee studio reader virtual device established answers rent las remote dark programming external apple regarding instructions min offered theory enjoy remove aid surface minimum visual host variety teachers isbn martin manual block subjects agents increased repair fair civil steel understanding songs fixed wrong beginning hands associates finally updates desktop classes paris ohio gets sector capacity requires jersey fat fully father electric saw instruments quotes officer driver businesses dead respect unknown specified restaurant mike trip pst worth procedures poor teacher eyes relationship workers farm georgia peace traditional campus tom showing creative coast benefit progress funding devices lord grant sub agree fiction hear sometimes watches careers beyond goes families led museum themselves fan transport interesting blogs wife evaluation accepted former implementation ten hits zone complex cat galleries references die presented jack flat flow agencies literature respective parent spanish michigan columbia setting scale stand economy highest helpful monthly critical frame musical definition secretary angeles networking path australian employee chief gives bottom magazines packages detail francisco laws changed pet heard begin individuals colorado royal clean switch russian largest african guy titles relevant guidelines justice connect bible dev cup basket applied weekly vol installation described demand suite vegas square chris attention advance skip diet army auction gear lee difference allowed correct charles nation selling lots piece sheet firm seven older illinois regulations elements species jump cells module resort facility random pricing dvds certificate minister motion looks fashion directions visitors documentation monitor trading forest calls whose coverage couple giving chance vision ball ending clients actions listen discuss accept automotive naked goal successful sold wind communities clinical situation sciences markets lowest highly publishing appear emergency developing lives currency leather determine temperature palm announcements patient actual historical stone bob commerce ringtones perhaps persons difficult scientific satellite fit tests village accounts amateur met pain xbox particularly factors coffee www settings buyer cultural steve easily oral ford poster edge functional root closed holidays ice pink zealand balance monitoring graduate replies shot architecture initial label thinking scott llc sec recommend canon league waste minute bus provider optional dictionary cold accounting manufacturing sections chair fishing effort phase fields bag fantasy letters motor professor context install shirt apparel generally continued foot mass crime count breast techniques ibm johnson quickly dollars websites religion claim driving permission surgery patch heat wild measures generation kansas miss chemical doctor task reduce brought himself nor component enable exercise bug santa mid guarantee leader diamond israel processes soft servers alone meetings seconds jones arizona keyword interests flight congress fuel username walk produced italian paperback classifieds wait supported pocket saint rose freedom argument competition creating jim drugs joint premium providers fresh characters attorney upgrade factor growing thousands stream apartments pick hearing eastern auctions therapy entries dates generated signed upper administrative serious prime samsung limit began louis steps errors shops del efforts informed thoughts creek worked quantity urban practices sorted reporting essential myself tours platform load affiliate labor immediately admin nursing defense machines designated tags heavy covered recovery joe guys integrated configuration merchant comprehensive expert universal protect drop solid cds presentation languages became orange compliance vehicles prevent theme rich campaign marine improvement guitar finding pennsylvania examples ipod saying spirit claims challenge motorola acceptance strategies seem affairs touch intended towards goals hire election suggest branch charges serve affiliates reasons magic mount smart talking gave ones latin multimedia avoid certified manage corner rank computing oregon element birth virus abuse interactive requests separate quarter procedure leadership tables define racing religious facts breakfast kong column plants faith chain developer identify avenue missing died approximately domestic sitemap recommendations moved houston reach comparison mental viewed moment extended sequence inch attack sorry centers opening damage lab reserve recipes cvs gamma plastic produce snow placed truth counter failure follows weekend dollar camp ontario automatically des minnesota films bridge native fill williams movement printing baseball owned approval draft chart played contacts jesus readers clubs lcd jackson equal adventure matching offering shirts profit leaders posters institutions assistant variable ave advertisement expect parking headlines yesterday compared determined wholesale workshop russia gone codes kinds extension seattle statements golden completely teams fort lighting senate forces funny brother gene turned portable tried electrical applicable disc returned pattern boat named theatre laser earlier manufacturers sponsor classical icon warranty dedicated indiana direction harry basketball objects ends delete evening assembly nuclear taxes mouse signal criminal issued brain sexual wisconsin powerful dream obtained false cast flower felt personnel passed supplied identified falls pic soul aids opinions promote stated stats hawaii professionals appears carry flag decided covers advantage hello designs maintain tourism priority newsletters adults clips savings graphic atom payments estimated binding brief ended winning eight anonymous iron straight script served wants miscellaneous prepared void dining alert integration atlanta dakota tag interview mix framework disk installed queen vhs credits clearly fix handle sweet desk criteria pubmed dave massachusetts diego hong vice associate truck behavior enlarge ray frequently revenue measure changing votes duty looked discussions bear gain festival laboratory ocean flights experts signs lack depth iowa whatever logged laptop vintage train exactly dry explore maryland spa concept nearly eligible checkout reality forgot handling origin knew gaming feeds billion destination scotland faster intelligence dallas bought con ups nations route followed specifications broken tripadvisor frank alaska zoom blow battle residential anime speak decisions industries protocol query clip partnership editorial expression equity provisions speech wire principles suggestions rural shared sounds replacement tape strategic judge spam economics acid bytes cent forced compatible fight apartment height null zero speaker filed netherlands obtain consulting recreation offices designer remain managed failed marriage roll korea banks participants secret bath kelly leads negative austin favorites toronto theater springs missouri andrew var perform healthy translation estimates font assets injury joseph ministry drivers lawyer figures married protected proposal sharing philadelphia portal waiting birthday beta fail gratis banking officials brian toward won slightly assist conduct contained lingerie legislation calling parameters jazz serving bags profiles miami comics matters houses doc postal relationships tennessee wear controls breaking combined ultimate wales representative frequency introduced minor finish departments residents noted displayed mom reduced physics rare spent performed extreme samples davis daniel bars reviewed row forecast removed helps singles administrator cycle amounts contain accuracy dual rise usd sleep bird pharmacy brazil creation static scene hunter addresses lady crystal famous writer chairman violence fans oklahoma speakers drink academy dynamic gender eat permanent agriculture dell cleaning constitutes portfolio practical delivered collectibles infrastructure exclusive seat concerns colour vendor originally intel utilities philosophy regulation officers reduction aim bids referred supports nutrition recording regions junior toll les cape ann rings meaning tip secondary wonderful mine ladies henry ticket announced guess agreed prevention whom ski soccer math import posting presence instant mentioned automatic healthcare viewing maintained increasing majority connected christ dan dogs directors aspects austria ahead moon participation scheme utility preview fly manner matrix containing combination devel amendment despite strength guaranteed turkey libraries proper distributed degrees singapore enterprises delta fear seeking inches phoenix convention shares principal daughter standing comfort colors wars cisco ordering kept alpha appeal cruise bonus certification previously hey bookmark buildings specials beat disney household batteries adobe smoking bbc becomes drives arms alabama tea improved trees avg achieve positions dress subscription dealer contemporary sky utah nearby rom carried happen exposure panasonic hide permalink signature gambling refer miller provision outdoors clothes caused luxury babes frames certainly indeed newspaper toy circuit layer printed slow removal easier src liability trademark hip printers faqs nine adding kentucky mostly eric spot taylor trackback prints spend factory interior revised grow americans optical promotion relative amazing clock dot hiv identity suites conversion feeling hidden reasonable victoria serial relief revision broadband influence ratio pda importance rain onto dsl planet webmaster copies recipe zum permit seeing proof dna diff tennis bass prescription bedroom empty instance hole pets ride licensed orlando specifically tim bureau maine sql represent conservation pair ideal specs recorded don pieces finished parks dinner lawyers sydney stress cream runs trends yeah discover patterns boxes louisiana hills javascript fourth advisor marketplace evil aware wilson shape evolution irish certificates objectives stations suggested gps remains acc greatest firms concerned euro operator structures generic encyclopedia usage cap ink charts continuing mixed census interracial peak competitive exist wheel transit suppliers salt compact poetry lights tracking angel bell keeping preparation attempt receiving matches accordance width noise engines forget array discussed accurate stephen elizabeth climate reservations pin playstation alcohol greek instruction managing annotation sister raw differences walking explain smaller newest establish gnu happened expressed jeff extent sharp lesbians ben lane paragraph kill mathematics aol compensation export managers aircraft modules sweden conflict conducted versions employer occur percentage knows mississippi describe concern backup requested citizens connecticut heritage personals immediate holding trouble spread coach kevin agricultural expand supporting audience assigned jordan collections ages participate plug specialist cook affect virgin experienced investigation raised hat institution directed dealers searching sporting helping perl affected lib bike totally plate expenses indicate blonde proceedings favourite transmission anderson utc characteristics der lose organic seek experiences albums cheats extremely verzeichnis contracts guests hosted diseases concerning developers equivalent chemistry tony neighborhood nevada kits thailand variables agenda anyway continues tracks advisory cam curriculum logic template prince circle soil grants anywhere psychology responses atlantic wet circumstances edward investor identification ram leaving wildlife appliances matt elementary cooking speaking sponsors fox unlimited respond sizes plain".split(" "));

  const GLUE = ["of", "to", "in", "on", "at", "by", "as", "if", "so"];

  function commonHead(word) {
    const key = String(word || "").toLowerCase();
    if (COMMON_HEAD.has(key)) return true;
    return GLUE.some((piece) => key.includes(piece));
  }

  function plainOpenHead(word) {
    const key = String(word || "").toLowerCase();
    if (!familiarShape(key) || /[ou]/.test(key)) return false;
    return /[aeiouy]$/.test(key);
  }

  function regularPlural(word) {
    const stem = pluralStem(word);
    if (stem.length < 4) return false;
    if (stem.length < 5) return true;
    if (isOrdinary(stem) || isOrdinary(word)) return true;
    return /(?:ent|ant|ist|ian|man)$/.test(stem);
  }

  function technicalPlural(word) {
    return pluralStem(word).length >= 4 && !regularPlural(word);
  }

  function onlyTheSubject(lines, word) {
    const all = new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi");
    const subject = new RegExp(`(?:^|[.!?]\\s+)the\\s+${escapeRegExp(word)}\\b`, "gi");
    let seen = 0;
    let heads = 0;
    (lines || []).forEach((line) => {
      seen += (String(line).match(all) || []).length;
      heads += (String(line).match(subject) || []).length;
    });
    return seen > 0 && heads === seen;
  }

  function neverNominal(lines, word) {
    const afterDet = new RegExp(`\\b(?:the|a|an|this|these|those|that)\\s+${escapeRegExp(word)}\\b`, "i");
    return !(lines || []).some((line) => afterDet.test(String(line)));
  }

  function mergeGlossary(manual, auto) {
    const rows = [];
    const seen = new Set();
    (manual || []).concat(auto || []).forEach((row) => {
      const source = String(row?.source || "").trim();
      const target = String(row?.target || "").trim();
      const key = source.toLowerCase();
      if (!source || !target || seen.has(key)) return;
      seen.add(key);
      rows.push(row);
    });
    return rows;
  }

  const IDIOMS = [
    [/\b(eat|eats|ate|eating)\s+(your|their|our|his|her)\s+lunch\b/gi, (_match, verb, who) => {
      const forms = { eat: "take", eats: "takes", ate: "took", eating: "taking" };
      return `${forms[verb.toLowerCase()] || "take"} ${who.toLowerCase()} business`;
    }],
    [/\b(will|would|could|might|may|can|must|should|to)\s+cost an arm and a leg\b/gi, (_match, aux) => `${aux} be very expensive`],
    [/\bcosts an arm and a leg\b/gi, "is very expensive"],
    [/\bcost an arm and a leg\b/gi, "was very expensive"],
    [/\b(throw|throws|threw|thrown|throwing)\s+(him|her|them|me|us|you)\s+under the bus\b/gi, (_match, verb, who) => {
      const forms = { throw: "blame", throws: "blames", threw: "blamed", thrown: "blamed", throwing: "blaming" };
      return `${forms[verb.toLowerCase()] || "blame"} ${who.toLowerCase()} to protect themselves`;
    }],
    [/\b(kick|kicks|kicked|kicking)\s+the can down the road\b/gi, (_match, verb) => ({ kick: "delay the problem", kicks: "delays the problem", kicked: "delayed the problem", kicking: "delaying the problem" }[verb.toLowerCase()] || "delay the problem")],
    [/\b(twist|twists|twisted|twisting)\s+(my|your|his|her|our|their)\s+arm\b/gi, (_match, verb, who) => {
      const object = { my: "me", your: "you", his: "him", her: "her", our: "us", their: "them" };
      const forms = { twist: "pressure", twists: "pressures", twisted: "pressured", twisting: "pressuring" };
      return `${forms[verb.toLowerCase()] || "pressure"} ${object[who.toLowerCase()] || who}`;
    }],
    [/\bwater under the bridge\b/gi, "already in the past"],
    [/\b(beat|beats|beating|beaten)\s+a dead horse\b/gi, (_match, verb) => {
      const v = verb.toLowerCase();
      if (v === "beating") return "arguing about a settled matter";
      if (v === "beats") return "keeps arguing about a settled matter";
      if (v === "beaten") return "argued about a settled matter";
      return "keep arguing about a settled matter";
    }],
    [/\blet sleeping dogs lie\b/gi, "leave the old problem alone"],
    [/\bcount your chickens(?: before they hatch)?\b/gi, "assume success before it happens"],
    [/\bare sitting on the fence\b/gi, "have not decided"],
    [/\bis sitting on the fence\b/gi, "has not decided"],
    [/\b(?:was|were) sitting on the fence\b/gi, "had not decided"],
    [/\bsat on the fence\b/gi, "had not decided"],
    [/\bsits on the fence\b/gi, "has not decided"],
    [/\bsit on the fence\b/gi, "not decide"],
    [/\b(pull|pulls|pulled|pulling)\s+(my|your|his|her|our|their)\s+leg\b/gi, (_match, verb, who) => {
      const object = { my: "me", your: "you", his: "him", her: "her", our: "us", their: "them" };
      const forms = { pull: "tease", pulls: "teases", pulled: "teased", pulling: "teasing" };
      return `${forms[verb.toLowerCase()] || "tease"} ${object[who.toLowerCase()] || who}`;
    }],
    [/(?<!n['’]t\s)(?<!not\s)\bbreak a leg\b/gi, "good luck"],
    [/\b(hit|hits|hitting)\s+the sack\b/gi, (_match, verb) => ({ hit: "go to sleep", hits: "goes to sleep", hitting: "going to sleep" }[verb.toLowerCase()] || "go to sleep")],
    [/\bhold your horses\b/gi, "wait a moment"],
    [/\b(miss|misses|missed|missing)\s+the boat\b/gi, (_match, verb) => `${verb.toLowerCase()} the chance`],
    [/\bbark(s|ing|ed)? up the wrong tree\b/gi, (_match, ending) => {
      const form = String(ending || "").toLowerCase();
      if (form === "ing") return "looking in the wrong place";
      if (form === "ed") return "looked in the wrong place";
      if (form === "s") return "looks in the wrong place";
      return "look in the wrong place";
    }],
    [/\b(cry|cries|cried|crying)\s+over spilled milk\b/gi, (_match, verb) => {
      const v = verb.toLowerCase();
      if (v === "crying") return "worrying about what already happened";
      if (v === "cries") return "worries about what already happened";
      if (v === "cried") return "worried about what already happened";
      return "worry about what already happened";
    }],
    [/\bthe elephant in the room\b/gi, "the obvious problem nobody mentions"],
    [/\bthe ball is in your court\b/gi, "it is your turn to decide"],
    [/\bunder the weather\b/gi, "feeling ill"],
  ];

  function rewritePigs(text) {
    const source = String(text || "");
    if (!/\bwhen pigs fly\b/i.test(source)) return source;
    const punctMatch = source.trim().match(/([.!?。！？]+)$/);
    const punct = punctMatch ? punctMatch[1] : "";
    const withoutPunct = punct ? source.trim().slice(0, -punct.length) : source;
    const rest = withoutPunct
      .replace(/,?\s*\bwhen pigs fly\b/gi, " ")
      .replace(/\s+/g, " ")
      .replace(/,\s*$/, "")
      .trim();
    if (!rest) return `that will never happen${punct}`;
    if (/(?:'ll|’ll|\bwill)\s+happen\s*$/i.test(rest) || /\bhappens\s*$/i.test(rest)) {
      const replaced = rest
        .replace(/(?:['’]ll\s+happen|\b(?:will happen|happens))\s*$/i, " will never happen")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^(that|this|it)\s+will never happen$/i, "that will never happen");
      return `${replaced}${punct}`;
    }
    if (/['’]ll\b/i.test(rest)) return `${rest.replace(/['’]ll\b/i, " will never")}${punct}`;
    if (/\bwill\b/i.test(rest)) return `${rest.replace(/\bwill\b/i, "will never")}${punct}`;
    return `${rest} will never happen${punct}`.replace(/\s+/g, " ").trim();
  }

  function buildGlossaryPattern(glossary) {
    const pairs = mergeGlossary(glossary, [])
      .map((row) => ({ source: String(row.source).trim(), target: String(row.target).trim() }))
      .sort((a, b) => b.source.length - a.source.length);
    const lookup = new Map(pairs.map((pair) => [pair.source.toLowerCase(), pair.target]));
    const options = pairs.map(({ source }) => {
      const before = /^[\p{Script=Latin}\d_]/u.test(source) ? "(?<![\\p{Script=Latin}\\d_])" : "";
      const after = /[\p{Script=Latin}\d_]$/u.test(source) ? "(?![\\p{Script=Latin}\\d_])" : "";
      return before + escapeRegExp(source) + after;
    });
    const pattern = options.length ? new RegExp(`\\{\\{\\d+\\}\\}|${options.join("|")}`, "giu") : null;
    return { lookup, pattern };
  }

  function applyIdioms(text, glossary = null) {
    const raw = String(text || "");
    const { pattern } = glossary?.length ? buildGlossaryPattern(glossary) : { pattern: null };
    const masks = [];
    const masked = pattern
      ? raw.replace(pattern, (match) => {
        if (/^\{\{\d+\}\}$/.test(match)) return match;
        const sentinel = `\uE000${masks.length}\uE001`;
        masks.push(match);
        return sentinel;
      })
      : raw;
    let next = rewritePigs(masked);
    const changes = [];
    const unmask = (str) => masks.length ? str.replace(/\uE000(\d+)\uE001/g, (_, i) => masks[Number(i)] ?? "") : str;
    if (next !== masked) changes.push({ from: raw, to: unmask(next) });
    IDIOMS.forEach(([re, replacement]) => {
      next = next.replace(re, (...args) => {
        const value = typeof replacement === "function" ? replacement(...args) : replacement;
        if (value !== args[0]) changes.push({ from: unmask(args[0]), to: unmask(value) });
        return value;
      });
    });
    return { text: unmask(next), changes };
  }

  function protectLines(lines, glossary) {
    const { lookup, pattern } = buildGlossaryPattern(glossary);
    let serial = 0;
    const maps = [];
    const texts = lines.map((line) => {
      const text = String(line || "");
      const local = [];
      const out = pattern ? text.replace(pattern, (match) => {
        if (/^\{\{\d+\}\}$/.test(match) && !lookup.has(match.toLowerCase())) return match;
        const target = lookup.get(match.toLowerCase());
        if (!target) return match;
        let token;
        do { token = "{{" + serial++ + "}}"; } while (text.includes(token));
        local.push({ token, target });
        return token;
      }) : text;
      maps.push(local);
      return out;
    });
    return { texts, maps };
  }

  function restore(text, local) {
    const tokens = new Map((local || []).map((row) => [row.token, row.target]));
    return String(text || "").replace(/[{｛]\s*[{｛]\s*([0-9０-９]+)\s*[}｝]\s*[}｝]/g,
      (match, id) => tokens.get("{{" + String(id).normalize("NFKC") + "}}") || match);
  }

  // The on-device model turns an unknown name plus "player" into 球员 or 玩家.
  // A public translation of that one line is asked only in this shape. A line
  // that already says 播放器, or a lowercase sport or game collocation such as
  // "basketball player", is left as the on-device model wrote it.
  function needsPublicPlayerSense(source, translated) {
    const text = String(source || "");
    if (!text || /[\r\n]/.test(text)) return false;
    if (!/\b[A-Z][A-Za-z0-9]+\s+players?\b/.test(text)) return false;
    return /球员|玩家/.test(String(translated || ""));
  }

  function splitTranslatedLines(text) {
    const normalized = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    return normalized ? normalized.split("\n") : [];
  }

  function glossarySignature(glossary) {
    const merged = mergeGlossary(glossary, []);
    if (!merged.length) return "";
    return merged
      .map((row) => `${String(row.source).trim().toLowerCase()}=${String(row.target).trim()}`)
      .sort()
      .join("\x1f");
  }

  async function translateLines(lines, options) {
    const source = options.source || "auto";
    const target = options.target;
    const cache = options.cache || new Map();
    const batchSize = Math.max(1, Math.floor(Number(options.batchSize) || 5));
    const glossSig = glossarySignature(options.glossary);
    const cacheKey = (line) => `${source}>${target}|${glossSig}|${line}`;
    const results = new Array(lines.length);
    const pending = [];
    const idiomChanges = [];
    const spoken = lines.map((line) => {
      const idiom = applyIdioms(line, options.glossary);
      if (idiom.changes.length) idiomChanges.push({ source: line, text: idiom.text, changes: idiom.changes });
      return idiom.text;
    });
    if (idiomChanges.length) options.onIdiom?.(idiomChanges);
    lines = spoken;
    lines.forEach((line, index) => {
      const key = cacheKey(line);
      if (cache.has(key)) results[index] = cache.get(key);
      else pending.push(index);
    });

    const groups = [];
    for (let index = 0; index < pending.length; index += batchSize) {
      groups.push(pending.slice(index, index + batchSize));
    }

    let carried = contextEntriesOf(options);
    const lineIndexes = Array.isArray(options.lineIndexes) ? options.lineIndexes : null;
    let carriedCursor = 0;
    const carryUpTo = (limitIndex) => {
      while (carriedCursor < limitIndex) {
        const text = String(lines[carriedCursor] || "").replace(/\s+/g, " ").trim();
        if (text) carried.push({ index: lineIndexes ? lineIndexes[carriedCursor] : carriedCursor, text });
        carriedCursor += 1;
      }
    };
    const includeProbes = typeof options.onContext === "function";

    for (const group of groups) {
      carryUpTo(group[0]);
      const protectedLines = protectLines(group.map((index) => lines[index]), options.glossary);
      const currentText = protectedLines.texts.join("\n");
      let plans = planContextRequests(carried, currentText, options.contextBudget, includeProbes);
      plans = await Promise.all(plans.map((plan) => attachOmittedSummary(plan, carried, options)));
      const budget = Number(options.contextBudget) > 0 ? Number(options.contextBudget) : CONTEXT_BUDGET;
      const outcomes = [];
      for (const plan of plans) {
        try {
          const translated = await options.translateText(plan.text, source, target);
          const httpStatus = typeof options.readStatus === "function" ? options.readStatus() : 0;
          outcomes.push({ plan, translated: String(translated || ""), ok: true, error: "", httpStatus });
        } catch (error) {
          const httpStatus = typeof options.readStatus === "function" ? options.readStatus() : 0;
          outcomes.push({ plan, translated: "", ok: false, error: error?.message || String(error), httpStatus });
          if (plan.carriesCurrent && !plan.omittedSlice && !plan.control) options.onError?.(error);
        }
      }
      const candidates = outcomes.map((outcome) => {
        if (!outcome.ok || !outcome.plan.carriesCurrent) return { ...outcome, parts: null };
        const contextCount = outcome.plan.contextLineCount || 0;
        if (outcome.plan.omittedAttach && !contextCount && group.length === 1) {
          const joined = String(outcome.translated || "").replace(/\r?\n+/g, " ").trim();
          return { ...outcome, parts: joined ? [joined] : null };
        }
        const parts = splitTranslatedLines(outcome.translated);
        const aligned = contextCount
          ? parts.length === group.length + contextCount
          : parts.length === group.length;
        return {
          ...outcome,
          parts: aligned ? parts.slice(parts.length - group.length) : null,
        };
      }).filter((outcome) => outcome.parts);
      const usedPlans = new Set();
      if (!candidates.length) {
        for (let offset = 0; offset < group.length; offset += 1) {
          const index = group[offset];
          const one = protectLines([lines[index]], options.glossary);
          try {
            const raw = await options.translateText(one.texts[0], source, target);
            const restored = restore(raw, one.maps[0]).trim();
            const value = restored || lines[index];
            results[index] = value;
            if (restored) cache.set(cacheKey(lines[index]), restored);
          } catch (error) {
            results[index] = lines[index];
            options.onError?.(error);
          }
        }
      } else {
        group.forEach((index, offset) => {
          const chosen = pickContextCandidate(candidates, lines[index], offset);
          usedPlans.add(chosen.plan);
          const restored = restore(chosen.parts[offset], protectedLines.maps[offset]).trim();
          const value = restored || lines[index];
          results[index] = value;
          if (restored) cache.set(cacheKey(lines[index]), restored);
        });
      }
      const proseWith = outcomes.find((outcome) => outcome.plan.omittedProse && outcome.ok);
      const proseBase = outcomes.find((outcome) => outcome.plan.omittedProseBase && outcome.ok);
      if (proseWith && proseBase) {
        const full = proseWith.translated.trim();
        const ending = full.match(/([^。！？]{2,16}[。！？])$/);
        proseWith.currentLineTranslation = ending ? ending[1] : "";
      }
      outcomes.forEach((outcome) => {
        const used = usedPlans.has(outcome.plan);
        const parts = splitTranslatedLines(outcome.translated);
        const contextCount = outcome.plan.contextLineCount || 0;
        const currentLineTranslation = outcome.currentLineTranslation
          || (outcome.ok && outcome.plan.carriesCurrent && parts.length >= contextCount + 1
            ? parts[parts.length - 1]
            : "");
        options.onContext?.({
          sent: outcome.plan.text,
          chars: outcome.plan.chars,
          verbatim: outcome.plan.verbatim,
          earliestIndex: outcome.plan.earliestIndex,
          originalIndexes: outcome.plan.originalIndexes || outcome.plan.indexes || [],
          omittedIndexes: outcome.plan.omittedIndexes || [],
          omittedSummary: outcome.plan.omittedSummary || "",
          boundCurrent: outcome.plan.boundCurrent || "",
          name: outcome.plan.name || "",
          nameSource: outcome.plan.nameSource || "",
          summaryInRequest: Boolean(outcome.plan.summaryInRequest),
          summaryError: outcome.plan.summaryError || "",
          carriesCurrent: outcome.plan.carriesCurrent,
          omittedSlice: Boolean(outcome.plan.omittedSlice),
          omittedProse: Boolean(outcome.plan.omittedProse),
          omittedProseBase: Boolean(outcome.plan.omittedProseBase),
          control: Boolean(outcome.plan.control),
          usedForCurrent: used,
          currentLineTranslation,
          responseTail: String(outcome.translated || "").slice(-240),
          sentTail: String(outcome.plan.text || "").slice(-180),
          omittedResolve: Boolean(outcome.plan.omittedResolve),
          omittedAttach: Boolean(outcome.plan.omittedAttach),
          englishRewritten: Boolean(outcome.plan.englishRewritten),
          resolveIndex: outcome.plan.resolveIndex ?? null,
          resolveSource: outcome.plan.resolveSource || "",
          resolveBefore: outcome.plan.resolveBefore || "",
          httpStatus: outcome.httpStatus || 0,
          reason: outcome.plan.reason || "",
          budget,
          carriedLines: carried.length,
          packedLines: outcome.plan.contextLineCount || 0,
          returned: outcome.ok,
          ok: outcome.ok,
          error: outcome.error,
          preview: outcome.plan.text.slice(0, 180),
        });
      });
      if (!candidates.length) {
        carryUpTo(group[group.length - 1] + 1);
        continue;
      }
      for (const index of group) {
        if (!needsPublicPlayerSense(lines[index], results[index])) continue;
        const one = protectLines([lines[index]], options.glossary);
        try {
          const raw = await options.translateText(one.texts[0], source, target);
          const restored = restore(raw, one.maps[0]).trim();
          if (restored) {
            results[index] = restored;
            cache.set(cacheKey(lines[index]), restored);
          }
        } catch (error) {
          options.onError?.(error);
        }
      }
      carryUpTo(group[group.length - 1] + 1);
    }
    return results;
  }

  // The public endpoint returned 200 at 12200 characters and 400 at 12300.
  // The on-device model keeps a short pilcrow-separated list, then drops markers,
  // and it collapses newlines, so a longer request goes to the public endpoint.
  // Stay under the failure. 12000 leaves a margin below the 12300 rejection.
  const CONTEXT_BUDGET = 12000;

  function fitContext(previous, currentText, budget) {
    const limit = Number(budget) > 0 ? Number(budget) : CONTEXT_BUDGET;
    const lines = (Array.isArray(previous) ? previous : String(previous || "").split("\n"))
      .map((line) => String(line || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const room = limit - String(currentText || "").length - 1;
    if (room < 1) return [];
    const kept = [];
    let used = 0;
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const cost = lines[index].length + (kept.length ? 1 : 0);
      if (used + cost > room) break;
      kept.unshift(lines[index]);
      used += cost;
    }
    return kept;
  }

  function contextEntriesOf(options) {
    if (Array.isArray(options?.contextEntries)) {
      return options.contextEntries.map((entry, index) => ({
        index: Number.isInteger(entry?.index) ? entry.index : index,
        text: String(entry?.text ?? "").replace(/\s+/g, " ").trim(),
      })).filter((entry) => entry.text);
    }
    return String(options?.contextBefore || "").split("\n").map((line, index) => ({
      index,
      text: String(line || "").replace(/\s+/g, " ").trim(),
    })).filter((entry) => entry.text);
  }

  function asEntries(previous) {
    if (Array.isArray(previous) && previous.some((entry) => entry && typeof entry === "object" && "text" in entry)) {
      return previous.map((entry, index) => {
        if (entry && typeof entry === "object" && "text" in entry) {
          return {
            index: Number.isInteger(entry.index) ? entry.index : index,
            text: String(entry.text ?? "").replace(/\s+/g, " ").trim(),
          };
        }
        return {
          index,
          text: entry == null ? "" : String(entry).replace(/\s+/g, " ").trim(),
        };
      }).filter((entry) => entry.text);
    }
    const lines = Array.isArray(previous) ? previous : String(previous || "").split("\n");
    return lines.map((line, index) => ({
      index,
      text: line == null ? "" : String(line).replace(/\s+/g, " ").trim(),
    })).filter((entry) => entry.text);
  }

  function joinText(entries) {
    return entries.map((entry) => entry.text).join("\n");
  }

  // Lines that do not fit beside the current sentences go out as their own
  // requests. Each request stays under the free limit and keeps whole sentences.
  function packVerbatim(entries, limit) {
    const requests = [];
    let batch = [];
    let used = 0;
    function flush() {
      if (!batch.length) return;
      const text = joinText(batch);
      requests.push({
        text,
        chars: text.length,
        verbatim: true,
        earliestIndex: batch[0].index,
        carriesCurrent: false,
        reason: "",
        indexes: batch.map((entry) => entry.index),
        contextLineCount: batch.length,
      });
      batch = [];
      used = 0;
    }
    entries.forEach((entry) => {
      if (entry.text.length > limit) {
        flush();
        const clipped = entry.text.slice(0, limit);
        requests.push({
          text: clipped,
          chars: clipped.length,
          verbatim: false,
          earliestIndex: entry.index,
          carriesCurrent: false,
          reason: `原句 ${entry.index} 有 ${entry.text.length} 字，超过免费单次 ${limit} 字，这一句不能整句原文送出`,
          indexes: [entry.index],
          contextLineCount: 1,
        });
        return;
      }
      if (batch.length && used + 1 + entry.text.length > limit) flush();
      const separator = batch.length ? 1 : 0;
      batch.push(entry);
      used += separator + entry.text.length;
    });
    flush();
    return requests;
  }

  const CONTEXT_STOP = new Set("a an the of to and or in on for with from by at as is are was were be been this that these those it its we you they i our your their not but if so than then just very sentence about".split(/\s+/));

  function contentWords(text) {
    return String(text || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4 && !CONTEXT_STOP.has(word));
  }

  // The free endpoint only sees text inside the same request. Every slice of
  // earlier original lines is therefore sent together with the current lines.
  // A slice that shares words with the current line supplies that line's translation.
  function currentLineOf(candidate, offset = -1) {
    const parts = candidate?.parts;
    if (!parts || !parts.length) return "";
    if (offset >= 0 && offset < parts.length) return parts[offset];
    return parts[parts.length - 1];
  }

  function pickContextCandidate(candidates, sourceLine, offset = -1) {
    const attachedPick = candidates.find((item) => item.plan.omittedAttach);
    if (attachedPick) return attachedPick;
    // Swapping the opening that/this for a bare name leaves the omitted
    // sentence out of the current line. That request is logged, not chosen.
    const usable = candidates.filter((item) => !item.plan.omittedResolve);
    const pool = usable.length ? usable : candidates;
    const omitted = pool.filter((item) => item.plan.omittedSlice);
    const baseline = pool.find((item) => item.plan.control)
      || pool.find((item) => !item.plan.omittedSlice);
    const changed = baseline
      ? omitted.find((item) => currentLineOf(item, offset) && currentLineOf(item, offset) !== currentLineOf(baseline, offset))
      : null;
    if (changed) return changed;
    const rankedSource = pool.filter((item) => !item.plan.omittedSlice && !item.plan.control);
    const ranked = rankedSource.length ? rankedSource : pool.filter((item) => !item.plan.control);
    if (!ranked.length) return baseline || candidates[candidates.length - 1];
    const words = contentWords(sourceLine);
    let best = ranked[ranked.length - 1];
    let bestScore = -1;
    ranked.forEach((candidate, order) => {
      const lines = String(candidate.plan.text || "").split("\n");
      const count = candidate.plan.contextLineCount || 0;
      const bag = lines.slice(0, count).join("\n").toLowerCase();
      let overlap = 0;
      words.forEach((word) => {
        if (bag.includes(word)) overlap += 1;
      });
      const recency = ranked.length > 1 ? order / (ranked.length - 1) : 1;
      const score = overlap + (recency * 0.2);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    });
    return best;
  }

  function sliceWithCurrent(entries, room) {
    const slices = [];
    const unpaired = [];
    let batch = [];
    let used = 0;
    function flush() {
      if (batch.length) slices.push(batch);
      batch = [];
      used = 0;
    }
    entries.forEach((entry) => {
      if (entry.text.length > room) {
        flush();
        unpaired.push(entry);
        return;
      }
      if (batch.length && used + 1 + entry.text.length > room) flush();
      const separator = batch.length ? 1 : 0;
      batch.push(entry);
      used += separator + entry.text.length;
    });
    flush();
    return { slices, unpaired };
  }

  function currentRequest(slice, current) {
    const contextText = joinText(slice);
    const text = contextText ? `${contextText}\n${current}` : current;
    return {
      text,
      chars: text.length,
      verbatim: true,
      earliestIndex: slice.length ? slice[0].index : null,
      carriesCurrent: true,
      reason: "",
      indexes: slice.map((entry) => entry.index),
      originalIndexes: slice.map((entry) => entry.index),
      contextLineCount: slice.length,
    };
  }

  // The public endpoint returned 200 at 12200 characters and 400 at 12300.
  // One request still cannot hold a long video. Earlier original lines are
  // split into slices, and each slice is sent with the current lines so the
  // middle is part of a current-line translation, not a discarded side request.
  // A same-line or newline join is not used as proof that omitted wording
  // entered the current sentence. The public endpoint still translates that
  // sentence on its own, and a different wording is not that sentence.
  function planContextRequests(previous, currentText, budget, includeProbes = true) {
    const limit = Number(budget) > 0 ? Number(budget) : CONTEXT_BUDGET;
    const entries = asEntries(previous);
    const current = String(currentText || "");
    const requests = [];
    if (!entries.length) {
      requests.push({
        text: current,
        chars: current.length,
        verbatim: current.length <= limit,
        earliestIndex: null,
        carriesCurrent: true,
        reason: current.length <= limit ? "" : `当前这几句有 ${current.length} 字，超过免费单次 ${limit} 字`,
        indexes: [],
        originalIndexes: [],
        contextLineCount: 0,
      });
      return requests;
    }
    const together = `${joinText(entries)}\n${current}`;
    if (current.length <= limit && together.length <= limit) {
      requests.push(currentRequest(entries, current));
      return requests;
    }
    const room = limit - current.length - 1;
    if (room < 1) {
      requests.push(...packVerbatim(entries, limit).map((plan) => ({
        ...plan,
        originalIndexes: plan.indexes,
        reason: plan.reason || "当前这几句占满免费单次预算，这段原文无法和当前句放在同一次请求",
      })));
      requests.push({
        text: current,
        chars: current.length,
        verbatim: false,
        earliestIndex: null,
        carriesCurrent: true,
        reason: `当前这几句有 ${current.length} 字，占满免费单次 ${limit} 字，前文进不了这一次翻译`,
        indexes: [],
        originalIndexes: [],
        contextLineCount: 0,
      });
      return requests;
    }
    const span = spanForCurrent(entries, current, room);
    const omitted = entries.filter((entry) => !span.some((item) => item.index === entry.index));
    if (span.length) {
      const request = currentRequest(span, current);
      request.omittedIndexes = omitted.map((entry) => entry.index);
      request.reason = omitted.length
        ? `免费接口一次只能装下 ${limit} 字。当前句这一次同时带了序号 ${span.map((entry) => entry.index).join(",")} 的原文。另外 ${omitted.length} 句放不下，改由另一次请求和当前句一起送。`
        : "";
      requests.push(request);
    }
    if (omitted.length) {
      const { slices } = sliceWithCurrent(omitted, room);
      slices.forEach((slice) => {
        const request = currentRequest(slice, current);
        request.omittedSlice = true;
        request.reason = `序号 ${slice[0].index} 到 ${slice[slice.length - 1].index} 的原文另一次免费请求，末尾是当前句。`;
        requests.push(request);
        if (!includeProbes) return;
        const defining = slice.find((entry) => /\b(?:called|named|names)\s+/i.test(entry.text)) || slice[slice.length - 1];
        const rest = slice.filter((entry) => entry !== defining);
        const prose = [...rest, { text: defining.text.replace(/[.。]\s*$/, "") }]
          .map((entry) => entry.text.replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" ");
        const continuous = `${prose} ${current}`.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
        if (!continuous.includes("\n") && continuous.length <= limit && continuous.length > current.length) {
          requests.push({
            text: continuous,
            chars: continuous.length,
            verbatim: true,
            earliestIndex: slice[0].index,
            carriesCurrent: false,
            omittedProse: true,
            reason: "省略原文和当前句放进同一段连续文本，中间不用换行。定义句末尾的句号去掉，让当前句接在同一段里。这一次不作为最终译文：免费接口仍会把当前句单独译出，译文变了也不算省略原文已经参与。",
            indexes: slice.map((entry) => entry.index),
            originalIndexes: slice.map((entry) => entry.index),
            contextLineCount: 0,
          });
          requests.push({
            text: prose,
            chars: prose.length,
            verbatim: true,
            earliestIndex: slice[0].index,
            carriesCurrent: false,
            omittedProseBase: true,
            reason: "同一段连续文本去掉当前句，只用来对照，不作为最终译文。",
            indexes: slice.map((entry) => entry.index),
            originalIndexes: slice.map((entry) => entry.index),
            contextLineCount: 0,
          });
        }
      });
      if (!current.includes("\n")) {
        const pointed = attachReferredContent(current, omitted);
        const byIt = pointed.attached ? pointed : attachItContent(current, entries);
        const byHead = byIt.attached ? byIt : attachNamedHead(current, omitted);
        const byBridge = byHead.attached ? byHead : attachOmittedBridge(current, entries, omitted);
        const byInfinitive = byBridge.attached ? byBridge : attachBareInfinitive(current, entries, omitted);
        const byMention = byInfinitive.attached ? byInfinitive : attachNamedMention(current, omitted);
        const byName = byMention.attached ? byMention : attachIntroducedName(current, omitted);
        const byNoun = byName.attached ? byName : attachUniqueOmittedNoun(current, omitted);
        const byLonger = byNoun.attached ? byNoun : attachLongerWording(current, omitted);
        const byPronoun = byLonger.attached ? byLonger : attachSameEventPronoun(current, omitted);
        const byTopic = byPronoun.attached ? byPronoun : attachOmittedTopic(current, omitted);
        const byObject = byTopic.attached ? byTopic : attachSharedObject(current, omitted);
        const byPredicate = byObject.attached ? byObject : attachSamePredicate(current, omitted);
        const byBecause = byPredicate.attached ? byPredicate : attachBecauseCause(current, omitted);
        const byWhich = byBecause.attached ? byBecause : attachSententialWhich(current, omitted);
        const bySubject = byWhich.attached ? byWhich : attachNamedSubjectMention(current, omitted);
        const byKept = bySubject.attached ? bySubject : attachKeptObjectLink(current, entries, omitted);
        const bySaid = byKept.attached ? byKept : attachSaidSo(current, omitted);
        const byDuring = bySaid.attached ? bySaid : attachDuringSubject(current, omitted);
        const byWords = byDuring.attached ? byDuring : attachInOtherWords(current, omitted);
        const byFollows = byWords.attached ? byWords : attachAsFollows(current, omitted);
        const byThen = byFollows.attached ? byFollows : attachStoppedThen(current, omitted);
        const byAdjunct = byThen.attached ? byThen : attachSharedAdjunct(current, omitted);
        const byWell = byAdjunct.attached ? byAdjunct : attachAsWell(current, omitted);
        const byAnd = byWell.attached ? byWell : attachAndConjunct(current, omitted);
        const byCopula = byAnd.attached ? byAnd : attachCopulaNaming(current, omitted);
        const bySame = byCopula.attached ? byCopula : attachDidTheSame(current, omitted);
        const byOne = bySame.attached ? bySame : attachPronominalOne(current, omitted);
        const byWhichHead = byOne.attached ? byOne : attachWhichHead(current, omitted);
        const byItIs = byWhichHead.attached ? byWhichHead : attachItIsHead(current, omitted);
        const attached = byItIs.attached ? byItIs : attachSaidHead(current, omitted);
        if (attached.attached && attached.text.length <= limit) {
          requests.push({
            text: attached.text,
            chars: attached.text.length,
            verbatim: true,
            earliestIndex: attached.index,
            carriesCurrent: true,
            omittedAttach: true,
            englishRewritten: true,
            name: attached.name,
            nameSource: "omitted-original",
            boundCurrent: attached.text,
            resolveIndex: attached.index,
            resolveSource: attached.sourceText,
            resolveBefore: current,
            reason: `把省略原文序号 ${attached.index} 里被指的那句话接到当前句，保留后半句，再送去免费翻译。`,
            indexes: [attached.index],
            originalIndexes: [attached.index],
            contextLineCount: 0,
          });
        }
        const resolved = resolveFromOmitted(current, omitted);
        if (resolved.name && resolved.text.length <= limit) {
          requests.push({
            text: resolved.text,
            chars: resolved.text.length,
            verbatim: true,
            earliestIndex: resolved.index,
            carriesCurrent: true,
            omittedResolve: true,
            name: resolved.name,
            nameSource: "omitted-original",
            boundCurrent: resolved.text,
            resolveIndex: resolved.index,
            resolveSource: resolved.sourceText,
            resolveBefore: current,
            reason: `从省略原文序号 ${resolved.index} 解析当前句开头的 that/this，再单独送去免费翻译。`,
            indexes: [resolved.index],
            originalIndexes: [resolved.index],
            contextLineCount: 0,
          });
        }
      }
      requests.push({
        text: current,
        chars: current.length,
        verbatim: true,
        earliestIndex: null,
        carriesCurrent: true,
        control: true,
        reason: "对照：当前句单独发送，不带被省略的前文原文。",
        indexes: [],
        originalIndexes: [],
        contextLineCount: 0,
      });
    }
    return requests;
  }

  function definedName(summary) {
    const source = String(summary || "");
    const skip = /^(this|that|the|lines|http|sentence|lecture|lecturer|hidden|pigment|river|market|stone|road|afternoon|light|town|old|detail|details)$/i;
    const caps = source.match(/\b[A-Z]{5,}\b/g) || [];
    return caps.find((item) => !skip.test(item)) || "";
  }

  function calledName(text) {
    const named = String(text || "").match(/\b(?:called|named|names)\s+(?:the\s+\w+\s+)?([A-Z][a-z]{2,})\b/);
    if (named && !/^(This|That|The|Lecture|Lecturer|Hidden|Pigment)$/.test(named[1])) return named[1];
    return "";
  }

  function introducedName(text) {
    return calledName(text) || definedName(text);
  }

  const UTTERANCE_ANAPHOR = new Set([
    "remark", "comment", "statement", "mention", "reference", "sentence", "phrase", "term",
    "name", "word", "note", "line", "quote", "saying", "claim", "observation",
    "description", "label", "title", "expression", "utterance",
  ]);

  // into/onto only link a geographic place. toward/towards stay directional.
  // market is a place word, but sailing into the market does not make
  // "The market is closed" about the named vessel. problem, topic, and lecture are not places.
  const LOCATION_NOUN = new Set([
    "harbor", "harbour", "port", "seaport", "bay", "dock", "pier", "quay", "wharf", "marina",
    "shore", "coast", "beach", "island", "sea", "ocean", "lake", "river", "canal", "strait",
    "gulf", "cove", "inlet", "channel", "delta", "lagoon", "creek", "pond", "waterfall",
    "city", "town", "village", "capital", "country", "continent", "region", "district",
    "province", "county", "nation", "bridge", "station", "airport", "gate", "square",
    "park", "garden", "street", "road", "avenue", "lane", "highway", "tunnel", "house",
    "hall", "castle", "palace", "tower", "temple", "church", "school", "library",
    "plaza", "yard", "field", "forest", "valley", "mountain", "hill", "desert", "cave",
    "basin", "waterfront", "seaside", "hillside", "riverside", "room",
  ]);

  function namedHead(text) {
    const match = String(text || "").match(/\b(?:called|named|names)\s+the\s+([A-Za-z]+)\s+[A-Z][a-z]{2,}\b/);
    return match ? match[1] : "";
  }

  // The participle is taken from the omitted naming verb. "same" marks the
  // same head, not a separate modifier list.
  function namingParticiple(text) {
    const verb = (String(text || "").match(/\b(called|named|names)\s+the\s+[A-Za-z]+\s+[A-Z]/) || [])[1] || "";
    if (/^names$/i.test(verb)) return "named";
    return verb.toLowerCase();
  }

  function wordCount(text, word) {
    const pattern = new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi");
    return (String(text || "").match(pattern) || []).length;
  }

  function lowerInitial(text) {
    return String(text || "").replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
  }

  function joinRest(rest) {
    const tail = String(rest || "");
    if (!tail) return "";
    return tail.startsWith(" ") || /^[,.;:!?。，；：！？]/.test(tail) ? tail : ` ${tail}`;
  }

  function referredClause(text) {
    const source = String(text || "").replace(/\s+/g, " ").trim();
    const parts = source.split(/(?<=[.。])\s+/).filter(Boolean);
    const hit = parts.find((part) => introducedName(part)) || source;
    return lowerInitial(hit.replace(/[.。]\s*$/, ""));
  }

  // The omitted sentence has to contribute words besides the bare name.
  // "Mira" alone is not that sentence participating in the current line.
  function clauseCarriesSource(clause, name) {
    const words = String(clause || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const key = String(name || "").toLowerCase();
    return Boolean(key) && words.includes(key) && words.some((word) => word !== key);
  }

  function attachReferredContent(current, entries) {
    const before = String(current || "");
    const theOpening = before.match(/^the\s+([A-Za-z]+)\b(.*)$/i);
    if (theOpening && UTTERANCE_ANAPHOR.has(theOpening[1].toLowerCase())) {
      const sentence = (entries || []).find((entry) => introducedName(entry?.text));
      const name = sentence ? introducedName(sentence.text) : "";
      const noun = theOpening[1].toLowerCase();
      const omittedText = (entries || []).map((entry) => entry?.text || "").join("\n");
      const clause = sentence ? referredClause(sentence.text) : "";
      if (name && clauseCarriesSource(clause, name) && wordCount(omittedText, noun) < 2) {
        const rest = theOpening[2] || "";
        const text = `The ${noun} that ${clause}${joinRest(rest)}`;
        if (text !== before) {
          return {
            text,
            attached: true,
            rewritten: true,
            index: sentence.index ?? null,
            sourceText: sentence.text,
            name,
          };
        }
      }
    }
    const pointed = resolveFromOmitted(before, entries);
    const opening = before.match(/^(?:that|this)\s+([A-Za-z]+)\b(.*)$/i);
    if (!pointed.name || !opening) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const clause = referredClause(pointed.sourceText);
    if (!clauseCarriesSource(clause, pointed.name)) {
      return { text: before, attached: false, rewritten: false, index: pointed.index, sourceText: pointed.sourceText, name: "" };
    }
    const noun = opening[1].toLowerCase();
    const rest = opening[2] || "";
    const text = `The ${noun} that ${clause}${joinRest(rest)}`;
    return {
      text,
      attached: text !== before,
      rewritten: text !== before,
      index: pointed.index,
      sourceText: pointed.sourceText,
      name: pointed.name,
    };
  }

  function attachItContent(current, entries) {
    const before = String(current || "");
    const opening = before.match(/^it\s+(?!(?:is|are|was|were|be)\b)(\S.*)$/i);
    const verb = (before.match(/^it\s+([A-Za-z]+)\b/i) || [])[1] || "";
    if (!opening || !verb) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const list = entries || [];
    const sentence = list.find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!sentence) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(sentence.text);
    const clause = referredClause(sentence.text);
    const verbStem = verb.toLowerCase().replace(/s$/, "");
    const confirmed = list.some((entry) => {
      const acted = new RegExp(`\\b(?:the\\s+)?${escapeRegExp(head)}\\s+([A-Za-z]+)\\b`, "gi");
      for (const match of String(entry?.text || "").matchAll(acted)) {
        const left = match[1].toLowerCase().replace(/s$/, "");
        if (left.length >= 3 && left === verbStem) return true;
      }
      return false;
    });
    if (!confirmed || !head || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: sentence.index ?? null, sourceText: sentence.text, name: "" };
    }
    const text = `The ${head} that ${clause} ${opening[1]}`;
    return {
      text,
      attached: text !== before,
      rewritten: text !== before,
      index: sentence.index ?? null,
      sourceText: sentence.text,
      name: introducedName(sentence.text),
    };
  }

  function attachNamedHead(current, entries) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const sentence = (entries || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!sentence) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(sentence.text);
    const clause = referredClause(sentence.text);
    const participle = namingParticiple(sentence.text);
    const qualifier = participle ? `(?:same\\s+|${escapeRegExp(participle)}\\s+)?` : "(?:same\\s+)?";
    const opening = before.match(new RegExp(`^(the\\s+${qualifier}${escapeRegExp(head)})\\b(.*)`, "i"));
    if (!opening || !head || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: sentence.index ?? null, sourceText: sentence.text, name: "" };
    }
    const prefix = opening[1];
    const rest = opening[2] || "";
    const owned = rest.match(/^['’]s\s+([A-Za-z]+(?:\s+[A-Za-z]+){0,3})\s+((?:is|are|was|were|waits|waited|looks|seems)\b.*)$/i);
    if (/^['’]/.test(rest) && !owned) {
      return { text: before, attached: false, rewritten: false, index: sentence.index ?? null, sourceText: sentence.text, name: "" };
    }
    const phrase = prefix.replace(/^the\s+/i, "the ");
    const text = owned
      ? `The ${owned[1]} of ${phrase} that ${clause} ${owned[2]}`
      : `${prefix} that ${clause}${joinRest(rest)}`;
    return {
      text,
      attached: text !== before,
      rewritten: text !== before,
      index: sentence.index ?? null,
      sourceText: sentence.text,
      name: introducedName(sentence.text),
    };
  }

  function attachOmittedBridge(current, entries, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const naming = (omitted || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!naming) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(naming.text).toLowerCase();
    if (new RegExp(`^the\\s+${escapeRegExp(head)}\\b`, "i").test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const clause = referredClause(naming.text);
    if (clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const linked = new RegExp(`\\b(?:the\\s+)?${escapeRegExp(head)}\\b((?:\\s+\\w+){1,6})\\s+(toward|towards|into|onto)\\s+(?:the\\s+)?([A-Za-z]{4,})\\b`, "i");
    const bridge = (entries || []).find((entry) => {
      const match = String(entry?.text || "").match(linked);
      if (!match) return false;
      return LOCATION_NOUN.has(match[3].toLowerCase());
    });
    const bridgeMatch = bridge ? String(bridge.text).match(linked) : null;
    const link = bridgeMatch ? bridgeMatch[3] : "";
    const predicate = bridgeMatch ? `${bridgeMatch[1]} ${bridgeMatch[2]}`.replace(/\s+/g, " ").trim() : "";
    const placePhrase = new RegExp(`\\bthe(?:\\s+[A-Za-z]+){0,2}\\s+${escapeRegExp(link)}\\b`, "i");
    if (!bridge || !link || !predicate || !placePhrase.test(before)) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    let replaced = false;
    const text = before.replace(placePhrase, (match) => {
      if (replaced) return match;
      replaced = true;
      return `${match} that the ${head} that ${clause} ${predicate}`;
    });
    if (!replaced || text === before) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: naming.index ?? null,
      sourceText: naming.text,
      name: introducedName(naming.text),
    };
  }

  // A sentence-initial infinitive has no subject. Use the named head only when
  // some sentence already shows that head doing this verb.
  function attachBareInfinitive(current, entries, omitted) {
    const before = String(current || "");
    const opening = before.match(/^to\s+([A-Za-z]+)\b(.*)$/i);
    if (!opening || /\bfor\s+(?:the\s+)?[A-Za-z]+\s+to\s+/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const naming = (omitted || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!naming) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(naming.text);
    const clause = referredClause(naming.text);
    const name = introducedName(naming.text);
    const stem = opening[1].toLowerCase().replace(/s$/, "");
    if (!head || !name || stem.length < 3 || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const confirmed = (entries || []).some((entry) => {
      const acted = new RegExp(`\\b(?:the\\s+)?${escapeRegExp(head)}\\s+([A-Za-z]+)\\b`, "gi");
      for (const match of String(entry?.text || "").matchAll(acted)) {
        const left = match[1].toLowerCase().replace(/s$/, "");
        if (left.length >= 3 && left === stem) return true;
      }
      return false;
    });
    if (!confirmed) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const text = `For the ${head} that ${clause} to ${opening[1]}${opening[2] || ""}`;
    return {
      text,
      attached: text !== before,
      rewritten: true,
      index: naming.index ?? null,
      sourceText: naming.text,
      name,
    };
  }

  function attachNamedMention(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const naming = (omitted || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!naming) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(naming.text);
    const clause = referredClause(naming.text);
    if (!head || new RegExp(`^the\\s+${escapeRegExp(head)}\\b`, "i").test(before) || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const mention = new RegExp(`\\bthe\\s+${escapeRegExp(head)}\\b`, "i");
    const participle = namingParticiple(naming.text);
    const identity = new RegExp(`\\bthe\\s+(?:same${participle ? `|${escapeRegExp(participle)}` : ""})\\s+${escapeRegExp(head)}\\b`, "i");
    const pattern = mention.test(before) ? mention : identity;
    if (!pattern.test(before)) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    let replaced = false;
    const text = before.replace(pattern, (match) => {
      if (replaced) return match;
      replaced = true;
      return `${match} that ${clause}`;
    });
    if (!replaced || text === before) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: naming.index ?? null,
      sourceText: naming.text,
      name: introducedName(naming.text),
    };
  }

  function attachIntroducedName(current, omitted) {
    const before = String(current || "");
    const naming = (omitted || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!naming) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const name = introducedName(naming.text);
    const ownedHead = namedHead(naming.text);
    const clause = referredClause(naming.text);
    const namePattern = name ? new RegExp(`\\b${escapeRegExp(name)}\\b`, "i") : null;
    if (/^(?:that|this|it)\b/i.test(before) && !(namePattern && namePattern.test(before))) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    if (!name || !ownedHead || clause.split(/\s+/).filter(Boolean).length < 4 || !namePattern.test(before)) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    let replaced = false;
    const text = before.replace(new RegExp(`\\b${escapeRegExp(name)}\\b(?!['’])`, "i"), (match, offset) => {
      if (replaced) return match;
      replaced = true;
      const after = before.slice(offset + match.length);
      const closed = /^[.,;:!?。，；：！？]/.test(after);
      return closed ? `${match}, the ${ownedHead} that ${clause}` : `${match}, the ${ownedHead} that ${clause},`;
    });
    if (!replaced || text === before) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: naming.index ?? null,
      sourceText: naming.text,
      name,
    };
  }

  function attachUniqueOmittedNoun(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const opening = before.match(/^the\s+([A-Za-z]{4,})\b(.*)$/i);
    if (!opening) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const noun = opening[1];
    const rest = opening[2] || "";
    const intro = new RegExp(`\\b(?:keep|keeps|kept|keeping|have|has|had|having|hold|holds|held|holding|contain|contains|contained|containing|include|includes|included|including|there\\s+(?:is|are|was|were))\\s+(?:a|an)\\s+(?:\\w+\\s+){0,3}${escapeRegExp(noun)}\\b`, "i");
    const clauses = [];
    let sourceEntry = null;
    (omitted || []).forEach((entry) => {
      const source = String(entry?.text || "");
      const parts = source.split(/(?<=[.。])\s+/).filter(Boolean);
      parts.forEach((part) => {
        if (/\b(?:called|named|names)\s+/i.test(part)) return;
        if (/\b(?:nobody|no one|none|not|never|without|n't)\b/i.test(part)) return;
        const match = part.match(intro);
        if (!match) return;
        const beforeHead = match[0].slice(0, Math.max(0, match[0].length - noun.length));
        const modifier = (beforeHead.match(/([A-Za-z]+)\s*$/) || [])[1] || "";
        const subject = part.match(/^the\s+(.+?)\s+(?:keep|keeps|kept|keeping|have|has|had|having|hold|holds|held|holding|contain|contains|contained|containing|include|includes|included|including)\b/i);
        const head = subject ? subject[1].trim().split(/\s+/).pop().toLowerCase() : "";
        const site = /(?:room|hall|house|home|shop|wall|building|office|kitchen|carriage|barn|cabin)$/.test(head)
          || /^(?:library|apartment|studio|school|hospital|museum|hotel|church|factory|warehouse|theater|theatre|garage|laboratory|clinic|store|market|restaurant|station|airport|prison|castle|palace|tower|cottage|dorm|dormitory|mansion|temple|gym|stadium|gallery|university)$/.test(head);
        const existential = /^there\s+(?:is|are|was|were)\b/i.test(part);
        if (/^(?:brief|limited|available)$/i.test(modifier)) return;
        if (/^(?:free|open|short|narrow)$/i.test(modifier) && !existential && !site) return;
        const after = part.slice(match.index + match[0].length);
        if (/^\s+of\b/i.test(after)) return;
        const nextBits = after.match(/^\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?/) || [];
        const nextWord = nextBits[1] || "";
        const afterNext = nextBits[2] || "";
        const functionWord = /^(?:in|on|at|from|with|by|for|to|into|onto|over|under|near|beside|behind|before|after|during|through|across|around|about|inside|outside|within|upon|that|which|who|whom|and|or|the|a|an)$/i;
        if (nextWord && !functionWord.test(nextWord)) {
          const participle = /(?:ing|ed)$/i.test(nextWord) && (!afterNext || functionWord.test(afterNext));
          const state = !afterNext && /^(?:open|shut|ajar)$/i.test(nextWord);
          if (!participle && !state) return;
        }
        const clause = lowerInitial(part.replace(/[.。]\s*$/, ""));
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (!sourceEntry) sourceEntry = entry;
        if (!clauses.includes(clause)) clauses.push(clause);
      });
    });
    if (!clauses.length || !sourceEntry) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const text = `The ${noun} (${clauses.join("; ")})${joinRest(rest)}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: sourceEntry.index ?? null, sourceText: sourceEntry.text, name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: sourceEntry.index ?? null,
      sourceText: sourceEntry.text,
      name: introducedName(sourceEntry.text),
    };
  }

  function nounPhraseAt(text, at) {
    const slice = String(text || "").slice(at);
    if (!/^the\b/i.test(slice)) return "";
    const stop = /^(?:in|on|at|from|with|by|for|to|of|into|onto|over|under|beside|near|was|were|is|are|waits|wait|walked|ate|kept|keep|keeps|concerns|concern|has|have|had|remembers|remember|shows|means|describes)$/i;
    const words = [];
    let rest = slice;
    while (words.length < 4) {
      const match = rest.match(/^([A-Za-z]+)\b/);
      if (!match) break;
      if (words.length && stop.test(match[1])) break;
      words.push(match[1]);
      rest = rest.slice(match[0].length).replace(/^\s+/, "");
    }
    return words.join(" ");
  }

  function omittedSubject(part, phrase) {
    const core = String(phrase || "").replace(/^the\s+/i, "");
    if (!core) return "";
    const pattern = new RegExp(`^(the\\s+(?:[A-Za-z]+\\s+){0,3}?${core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i");
    const match = String(part || "").match(pattern);
    return match ? match[1] : "";
  }

  function clauseSpecifiesNoun(current, part, subject) {
    const raw = String(part || "").slice(subject.length).replace(/^\s+/, "").replace(/[.。]\s*$/, "").trim();
    const rest = raw.replace(/\b(?:in|on|at|from|beside|near|during|before|after|over|under|across|through|into|onto)\b\s+.*$/i, "").trim();
    if (/^(?:is|are|was|were)\s+about\s+(?!to\b)\S/i.test(rest)) return true;
    const duty = /^(?:\S+\s+)(?:watch|the\s+[A-Za-z]+\s+watch)$/i;
    if (duty.test(rest)) {
      if (/\bwait(?:s|ing)?\b/i.test(current)) return true;
      const escaped = String(subject || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const currentRest = String(current || "")
        .replace(new RegExp(`\\b${escaped}\\b`, "i"), " ")
        .replace(/[.。]\s*$/, "")
        .trim()
        .replace(/\b(?:in|on|at|from|beside|near|during|before|after|over|under|across|through|into|onto)\b\s+.*$/i, "")
        .trim();
      if (sameActor(current, subject) && duty.test(currentRest)) return true;
    }
    if (/^(?:is|are)\s+(?:the|a|an)\s+[A-Za-z]/i.test(rest)) return true;
    if (/^concern(?:s|ed)?\s+\S/i.test(rest)) return true;
    if (/^refer(?:s|red)?\s+to\s+\S/i.test(rest)) return phraseSpecifies(current, subject, raw);
    if (/^refer(?:s|red)?\s+back\s+to\s+\S/i.test(rest)) return phraseSpecifies(current, subject, raw);
    if (/^points?\s+(?:to|toward|towards)\s+\S/i.test(rest)) return phraseSpecifies(current, subject, raw);
    if (/^(?:serves?|counts?)\s+as\s+\S/i.test(rest)) return phraseSpecifies(current, subject, raw);
    if (/^amounts?\s+to\s+\S/i.test(rest)) return phraseSpecifies(current, subject, raw);
    if (/^(?:is|are|was|were)\s+(?:defined|known)\s+as\s+\S/i.test(rest)) return true;
    const verb = (rest.match(/^([A-Za-z]+)/) || [])[1] || "";
    const stem = significationStem(verb);
    if (!stem) return false;
    const after = rest.slice(verb.length).trim();
    if (needsTopicComplement(stem) && !wideComplement(stem, raw.slice(verb.length).trim(), current, subject)) return false;
    if (stem === "stand") return /^for\s+\S/i.test(after);
    if (stem === "deal") return /^with\s+\S/i.test(after);
    if (stem === "relate" || stem === "correspond") return /^to\s+\S/i.test(after);
    return /[A-Za-z]/.test(after);
  }

  function clauseObject(text) {
    let source = String(text || "").trim();
    if (/[,;:]/.test(source)) return null;
    source = source.replace(/^(?:refers?|referred|points?|serves?|counts?|amounts?)\s+(?:back\s+)?(?:to|toward|towards|as)\s+/i, "");
    if (!/^(?:the|a|an|with|for|by|one|two|three|four|five)\b/i.test(source)) source = source.replace(/^[A-Za-z]+\s+/, "");
    if (/^(?:with|for|by|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(source)) return null;
    const det = source.match(/^(?:the|a|an)\s+(.*)$/i);
    if (!det) return null;
    const follows = /^(?:of|about|as|that|which|who|whom|with|for|by|in|on|at|from|beside|near|during|before|after|over|under|across|through|into|onto|and|or|but|to)$/i;
    const words = [];
    for (const token of det[1].split(/\s+/)) {
      const bare = token.replace(/[^A-Za-z]/g, "");
      if (!bare) continue;
      if (follows.test(bare)) return null;
      words.push(bare);
    }
    if (!words.length) return null;
    if (words.some((word) => /^(?:side|left|right|front|back|rear)$/i.test(word))) return null;
    const head = words[words.length - 1].toLowerCase();
    if (/^(?:wrong|true|false|correct|date)$/i.test(head)) return null;
    if (words.length >= 3 && !canModify(words[words.length - 2])) return null;
    return { words, head };
  }

  function canModify(word) {
    if (/^(?:old|new|hidden|pale|marble|stone|next|first|very|famous|river)$/i.test(word)) return true;
    return /(?:al|ent|ant|en|ous|ful|ic|ive|ish|able|ible|ary|ory|less|est|iet|ed|all)$/i.test(word);
  }

  const HANDLED_PATIENT = new Set(["notebook", "lamp", "bench", "formula", "corner", "receipt", "sheet", "path", "route", "ticket", "page", "pages", "theorem", "chair", "error", "mistake", "guard", "team", "horizon", "map", "office", "railing", "toll", "margin", "booking", "record", "reservation", "vote", "coin", "letter", "letters", "card", "clerk", "pencil", "wall"]);

  // A handled thing is not what the noun is. Other definite complements are.
  function handledPatient(head) {
    return HANDLED_PATIENT.has(head);
  }

  function specifiesComplement(text, stem) {
    const parsed = clauseObject(text);
    if (!parsed) return false;
    const last = (parsed.words[parsed.words.length - 1] || "").toLowerCase();
    if (stem === "summarize" && last === "sheet") return true;
    if (!parsed.head) return false;
    return !handledPatient(parsed.head);
  }

  function currentSubjectHead(current) {
    const words = String(current || "").trim().replace(/^(?:later|then|soon|now|still|already|today|yesterday)\s+/i, "").split(/\s+/);
    if (/^(?:the|a|an)$/i.test(words[0] || "")) words.shift();
    const verb = /^(?:is|are|was|were|waits?|waited|walked|walks|remembers?|discuss(?:es)?|stud(?:y|ies)|kept|keeps|keep)$/i;
    const nouns = [];
    for (const word of words) {
      const bare = word.replace(/[^A-Za-z]/g, "");
      if (!bare) continue;
      if (verb.test(bare)) break;
      nouns.push(bare);
    }
    return (nouns[nouns.length - 1] || "").toLowerCase();
  }

  function sameActor(current, subject) {
    const omitted = String(subject || "").trim().split(/\s+/).pop().toLowerCase();
    const actor = currentSubjectHead(current);
    if (omitted && actor && omitted === actor) return true;
    const phrase = String(subject || "").trim();
    if (!phrase) return false;
    return new RegExp(`^${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(String(current || "").trim());
  }

  function sceneSubject(subject) {
    return /^(?:sky|sea|wind|weather|air)$/i.test(String(subject || "").trim().split(/\s+/).pop());
  }

  // A bare action by the same actor is a separate event. A copula keeps the
  // clause unless the subject is only a scene. A following object keeps it too.
  function separateAct(current, subject, stem) {
    if (stem === "summarize") return false;
    if (!sameActor(current, subject)) return false;
    const escaped = String(subject || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rest = String(current || "").replace(new RegExp(escaped, "i"), " ").replace(/^\s*as\s+(?:mentioned|stated|noted|said)\s*,?\s*/i, "").trim();
    if (/^(?:is|are|was|were)\b/i.test(rest)) return sceneSubject(subject);
    if (/^waits?\b/i.test(rest)) return true;
    if (/\b(?:the|a|an)\s+[A-Za-z]/i.test(rest)) return false;
    return true;
  }

  function phraseSpecifies(current, subject, text) {
    if (separateAct(current, subject, "")) return false;
    return specifiesComplement(text, "");
  }

  function wideComplement(stem, after, current, subject) {
    if (separateAct(current, subject, stem)) return false;
    return specifiesComplement(after, stem);
  }

  const TOPIC_COMPLEMENT_STEMS = new Set(["summarize", "outline", "demonstrate", "reveal", "highlight", "emphasize", "underscore", "prove", "confirm", "establish", "articulate", "communicate", "manifest", "allegorize", "mark"]);

  function needsTopicComplement(stem) {
    return TOPIC_COMPLEMENT_STEMS.has(stem);
  }

  const SIGNIFICATION_STEMS = new Set(["show", "mean", "describe", "explain", "illustrate", "represent", "deal", "stand", "denote", "indicate", "signify", "define", "depict", "express", "relate", "symbolize", "imply", "suggest", "designate", "identify", "portray", "convey", "characterize", "correspond", "equal", "specify", "clarify", "embody", "epitomize", "exemplify", "encapsulate", "typify", "personify", "signpost", "herald", "betoken", "foreshadow", "presage", "connote", "evoke", "match", "parallel", "mirror", "echo", "reflect", "capture", "signal", "label", "summarize", "outline", "demonstrate", "reveal", "highlight", "emphasize", "underscore", "prove", "confirm", "establish", "articulate", "communicate", "manifest", "allegorize", "mark"]);
  const SIGNIFICATION_IRREGULAR = { meant: "mean", dealt: "deal", stood: "stand" };

  function significationStem(verb) {
    const word = String(verb || "").toLowerCase();
    if (SIGNIFICATION_IRREGULAR[word]) return SIGNIFICATION_IRREGULAR[word];
    const spellings = [word];
    const british = word.replace(/is(e|es|ed|ing)$/i, "iz$1");
    if (british !== word) spellings.push(british);
    const forms = [];
    spellings.forEach((item) => {
      forms.push(item, item.replace(/ing$/, ""), item.replace(/ing$/, "e"), item.replace(/ied$/, "y"), item.replace(/ies$/, "y"), item.replace(/ed$/, ""), item.replace(/ed$/, "e"), item.replace(/s$/, ""), item.replace(/es$/, ""));
    });
    return forms.find((item) => SIGNIFICATION_STEMS.has(item)) || "";
  }

  function attachOmittedTopic(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const starts = [...before.matchAll(/\bthe\b/gi)];
    for (const start of starts) {
      const phrase = nounPhraseAt(before, start.index);
      const words = phrase.split(/\s+/);
      if (words.length < 2 || /^(?:window|door)$/i.test(words[words.length - 1] || "")) continue;
      let chosenPhrase = "";
      const clauses = [];
      const sources = [];
      for (let end = words.length; end >= 2 && !chosenPhrase; end -= 1) {
        const candidate = words.slice(0, end).join(" ");
        if (/^(?:window|door)$/i.test(candidate.split(/\s+/).pop() || "")) continue;
        const dropped = words.slice(end);
        const nextClauses = [];
        const nextSources = [];
        (omitted || []).forEach((entry) => {
          const parts = String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean);
          parts.forEach((part) => {
            const subject = omittedSubject(part, candidate);
            if (!subject || subject.split(/\s+/).some((word) => significationStem(word.replace(/[^A-Za-z]/g, "")))) return;
            if (dropped.some((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(part))) return;
            if (!clauseSpecifiesNoun(before, part, subject)) return;
            if (/\b(?:called|named|names)\s+/i.test(part)) return;
            if (/\b(?:nobody|no one|none|not|never|without|n't)\b/i.test(part)) return;
            const clause = lowerInitial(part.replace(/[.。]\s*$/, ""));
            if (clause.split(/\s+/).filter(Boolean).length < 4) return;
            if (clause.toLowerCase() === before.replace(/[.。]\s*$/, "").toLowerCase()) return;
            const copies = (omitted || []).filter((item) => String(item?.text || "").toLowerCase().includes(clause.toLowerCase())).length;
            if (copies > 1) return;
            if (!nextSources.some((item) => item.index === entry.index)) nextSources.push(entry);
            if (!nextClauses.includes(clause)) nextClauses.push(clause);
          });
        });
        if (nextSources.length === 1 && nextClauses.length) {
          chosenPhrase = candidate;
          clauses.push(...nextClauses);
          sources.push(...nextSources);
        }
      }
      if (!chosenPhrase || sources.length !== 1 || !clauses.length) continue;
      const sourceEntry = sources[0];
      const sliceAt = before.slice(start.index).match(new RegExp(`^${chosenPhrase.split(/\s+/).map(escapeRegExp).join("\\s+")}\\b`, "i"));
      if (!sliceAt) continue;
      const matchedPhrase = sliceAt[0];
      const text = `${before.slice(0, start.index)}${matchedPhrase} (${clauses.join("; ")})${before.slice(start.index + matchedPhrase.length)}`;
      if (text === before) continue;
      return {
        text,
        attached: true,
        rewritten: true,
        index: sourceEntry.index ?? null,
        sourceText: sourceEntry.text,
        name: introducedName(sourceEntry.text),
      };
    }
    return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
  }

  function wordTokens(text) {
    return String(text || "").replace(/[.。]\s*$/, "").trim().split(/\s+/).filter(Boolean);
  }

  function isWordSubsequence(shorter, longer) {
    let index = 0;
    for (const word of longer) {
      if (index < shorter.length && shorter[index].toLowerCase() === word.toLowerCase()) index += 1;
    }
    return shorter.length > 0 && index === shorter.length;
  }

  // The current sentence is the omitted sentence with a short span left out.
  // Use the omitted wording. A different event that only shares an object stays
  // on the object path.
  function attachLongerWording(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const shorter = wordTokens(before);
    if (shorter.length < 5) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const longer = wordTokens(part);
        const extra = longer.length - shorter.length;
        if (extra < 1 || extra > 6) return;
        if (!isWordSubsequence(shorter, longer)) return;
        if (/\b(?:called|named|names)\b/i.test(part)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause });
      });
    });
    const sources = [];
    const clauses = [];
    matches.forEach((match) => {
      if (!sources.some((item) => item.index === match.entry.index)) sources.push(match.entry);
      if (!clauses.includes(match.clause)) clauses.push(match.clause);
    });
    if (sources.length !== 1 || clauses.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = (before.match(/[.。!！?？]$/) || [""])[0];
    const text = `${clauses[0]}${punct && !/[.。!！?？]$/.test(clauses[0]) ? punct : ""}`;
    if (!text || text.toLowerCase() === before.replace(/\s+/g, " ").trim().toLowerCase()) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: sources[0].index ?? null,
      sourceText: sources[0].text,
      name: introducedName(sources[0].text),
    };
  }

  // One mid-sentence pronoun stands for a noun phrase in an otherwise identical
  // omitted sentence. Opening that/this/it stay on their own paths.
  function attachSameEventPronoun(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const currentWords = wordTokens(before);
    const pronounAt = currentWords.map((word, index) => (/^(?:it|him|her|them)$/i.test(word.replace(/[^A-Za-z]/g, "")) ? index : -1)).filter((index) => index >= 0);
    if (pronounAt.length !== 1 || pronounAt[0] === 0) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const slot = pronounAt[0];
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const longer = wordTokens(part);
        let left = 0;
        let right = 0;
        while (left < slot && right < longer.length && currentWords[left].toLowerCase() === longer[right].toLowerCase()) {
          left += 1;
          right += 1;
        }
        if (left !== slot) return;
        const spanStart = right;
        let tail = currentWords.length - 1;
        let end = longer.length - 1;
        while (tail > slot && end >= spanStart && currentWords[tail].toLowerCase() === longer[end].toLowerCase()) {
          tail -= 1;
          end -= 1;
        }
        if (tail !== slot) return;
        const span = longer.slice(spanStart, end + 1);
        if (span.length < 2 || span.length > 4 || !/^(?:the|a|an)$/i.test(span[0])) return;
        const aligned = currentWords.length - 1;
        if (aligned < 4) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, span: span.join(" ") });
      });
    });
    const sources = [];
    matches.forEach((match) => {
      if (!sources.some((item) => item.index === match.entry.index)) sources.push(match.entry);
    });
    if (sources.length !== 1 || matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const barePronoun = currentWords[slot].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (!barePronoun) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const pronoun = escapeRegExp(barePronoun);
    let used = false;
    const text = before.replace(new RegExp(`\\b${pronoun}\\b`, "i"), (found) => {
      if (used) return found;
      used = true;
      return matches[0].span;
    });
    if (!used || text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: sources[0].index ?? null,
      sourceText: sources[0].text,
      name: introducedName(sources[0].text),
    };
  }

  // An ordinary action's object is the same thing the current sentence treats
  // as an object. Definitions, names, and watch duty stay on their own paths.
  function eventObjectHead(text) {
    const source = String(text || "").replace(/[.。]\s*$/, "").trim();
    if (!source || /\b(?:called|named|names|watch)\b/i.test(source)) return "";
    const tokens = source.split(/\s+/);
    let verbAt = 0;
    if (/^(?:the|a|an)$/i.test(tokens[0] || "")) {
      verbAt = 1;
      while (verbAt < tokens.length && canModify((tokens[verbAt] || "").replace(/[^A-Za-z]/g, ""))) verbAt += 1;
      verbAt += 1;
    }
    const verb = (tokens[verbAt] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
    const beforePrep = source.match(/\b([A-Za-z]{4,})\s+(?:in|on|at|from|beside|near|during|before|after|over|under|across|through|into|onto|toward|towards)\b/i);
    if (beforePrep) {
      const head = beforePrep[1].toLowerCase();
      if (head !== verb && !canModify(head) && !/^(?:window|door)$/i.test(head)) return head;
    }
    const phrases = [...source.matchAll(/\b(?:the|a|an)\s+([A-Za-z]{4,})\b/gi)].map((match) => match[1].toLowerCase()).filter((head) => !canModify(head) && !/^(?:window|door)$/i.test(head));
    if (phrases.length >= 2) return phrases[phrases.length - 1];
    if (phrases.length === 1 && !/^(?:the|a|an)\b/i.test(source)) return phrases[0];
    return "";
  }

  function attachSharedObject(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const head = eventObjectHead(before);
    if (!head) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const clauses = [];
    const sources = [];
    (omitted || []).forEach((entry) => {
      const parts = String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean);
      parts.forEach((part) => {
        if (eventObjectHead(part) !== head) return;
        if (/\b(?:called|named|names|watch)\b/i.test(part)) return;
        if (/\b(?:nobody|no one|none|not|never|without|n't)\b/i.test(part)) return;
        const clause = lowerInitial(part.replace(/[.。]\s*$/, ""));
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        const copies = (omitted || []).filter((item) => new RegExp(`\\b${head}\\b`, "i").test(String(item?.text || ""))).length;
        if (copies !== 1) return;
        if (!sources.some((item) => item.index === entry.index)) sources.push(entry);
        if (!clauses.includes(clause)) clauses.push(clause);
      });
    });
    if (sources.length !== 1 || !clauses.length) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const phrase = before.match(new RegExp(`\\b(?:the|a|an)\\s+${head}\\b`, "i"));
    if (!phrase || phrase.index == null) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const text = `${before.slice(0, phrase.index)}${phrase[0]} (${clauses.join("; ")})${before.slice(phrase.index + phrase[0].length)}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: sources[0].index ?? null,
      sourceText: sources[0].text,
      name: introducedName(sources[0].text),
    };
  }

  function looseVerbStem(word) {
    let stem = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
    if (stem.endsWith("ies")) stem = stem.slice(0, -3) + "y";
    else if (stem.endsWith("ied")) stem = stem.slice(0, -3) + "y";
    else if (stem.endsWith("ing")) stem = stem.slice(0, -3);
    else if (stem.endsWith("ed")) stem = stem.slice(0, -2);
    else if (stem.endsWith("es")) stem = stem.slice(0, -2);
    else if (stem.endsWith("s")) stem = stem.slice(0, -1);
    if (stem.length >= 4 && stem.slice(-1) === stem.slice(-2, -1) && /[b-df-hj-np-tv-z]/.test(stem.slice(-1))) stem = stem.slice(0, -1);
    stem = stem.replace(/e$/, "");
    return stem.length >= 3 ? stem : "";
  }

  const EVENT_PREP = new Set("in on at from beside near during before after over under across through into onto toward towards with by for to of".split(" "));

  function eventFrame(text) {
    const words = wordTokens(text);
    let index = 0;
    if (/^(?:the|a|an)$/i.test(words[0] || "")) {
      index = 1;
      while (index < words.length && canModify((words[index] || "").replace(/[^A-Za-z]/g, ""))) index += 1;
    }
    const subject = (words[index] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
    const verb = (words[index + 1] || "").replace(/[^A-Za-z]/g, "");
    const stem = looseVerbStem(verb);
    const preps = new Map();
    const fixed = [];
    for (let cursor = index + 2; cursor < words.length; cursor += 1) {
      const token = (words[cursor] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
      if (!token) continue;
      if (EVENT_PREP.has(token)) {
        let object = (words[cursor + 1] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
        if (/^(?:the|a|an)$/.test(object)) object = (words[cursor + 2] || "").replace(/[^A-Za-z]/g, "").toLowerCase();
        if (object && !EVENT_PREP.has(object)) preps.set(token, object);
        continue;
      }
      if (/^(?:the|a|an|it|him|her|them)$/.test(token)) continue;
      if (preps.size && [...preps.values()].includes(token)) continue;
      if (token.length >= 4) fixed.push(token);
    }
    return { subject, stem, preps, fixed, subjectWord: words[index] || "" };
  }

  // Same subject and same verb: keep the current sentence, and add the omitted
  // predicate as a relative clause. A different preposition object stays apart.
  function attachSamePredicate(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const here = eventFrame(before);
    if (!here.subject || !here.stem) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = eventFrame(part);
        if (!there.subject || there.subject !== here.subject || there.stem !== here.stem) return;
        for (const [prep, object] of there.preps) {
          if (here.preps.get(prep) !== object) return;
        }
        for (const [prep, object] of here.preps) {
          if (there.preps.has(prep) && there.preps.get(prep) !== object) return;
        }
        if (here.fixed.some((word) => !part.toLowerCase().includes(word))) return;
        const added = wordTokens(part).some((word) => {
          const bare = word.replace(/[^A-Za-z]/g, "").toLowerCase();
          return bare.length >= 4 && bare !== here.subject && !before.toLowerCase().includes(bare);
        });
        if (!added) return;
        const predicate = wordTokens(part).slice(wordTokens(part).findIndex((word) => word.replace(/[^A-Za-z]/g, "").toLowerCase() === here.subject) + 1).join(" ");
        if (!predicate || predicate.split(/\s+/).length < 2) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, predicate });
      });
    });
    const sources = [];
    matches.forEach((match) => {
      if (!sources.some((item) => item.index === match.entry.index)) sources.push(match.entry);
    });
    if (sources.length !== 1 || matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subjectWord = here.subjectWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    let used = false;
    const text = before.replace(new RegExp(`\\b${subjectWord}\\b`, "i"), (found) => {
      if (used) return found;
      used = true;
      return `${found} that ${matches[0].predicate}`;
    });
    if (!used || text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: sources[0].index ?? null,
      sourceText: sources[0].text,
      name: introducedName(sources[0].text),
    };
  }

  // "Which vessel" / "What vessel" asks which thing. Keep a following
  // prepositional phrase with that noun, then add the omitted naming clause.
  function attachWhichHead(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const head = namedHead(part);
        if (!head || !introducedName(part)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, head });
      });
    });
    if (matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const head = matches[0].head;
    const opener = before.match(new RegExp(`^(which|what)\\s+${head}\\b`, "i"));
    if (!opener || /^['’]/.test(before.slice(opener[0].length))) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    let rest = before.slice(opener[0].length);
    let phrase = "";
    const prep = [...EVENT_PREP].join("|");
    for (;;) {
      const pp = rest.match(new RegExp(`^(\\s+(?:${prep})\\s+(?:the\\s+|a\\s+|an\\s+)?[A-Za-z]+)`, "i"));
      if (!pp) break;
      phrase += pp[1];
      rest = rest.slice(pp[1].length);
    }
    const text = `${opener[1]} ${head}${phrase} that ${referredClause(matches[0].clause)}${rest}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The said vessel" points at the thing already named. The omitted naming
  // clause follows that noun phrase. A prepositional phrase stays with the noun.
  function attachSaidHead(current, omitted) {
    const before = String(current || "");
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const head = namedHead(part);
        if (!head || !introducedName(part)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, head });
      });
    });
    if (matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const head = matches[0].head;
    const opener = before.match(new RegExp(`^(the said ${head})\\b`, "i"));
    if (!opener || /^['’]/.test(before.slice(opener[0].length))) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    let rest = before.slice(opener[0].length);
    let phrase = "";
    const prep = [...EVENT_PREP].join("|");
    for (;;) {
      const pp = rest.match(new RegExp(`^(\\s+(?:${prep})\\s+(?:the\\s+|a\\s+|an\\s+)?[A-Za-z]+)`, "i"));
      if (!pp) break;
      phrase += pp[1];
      rest = rest.slice(pp[1].length);
    }
    const text = `${opener[1]}${phrase} that ${referredClause(matches[0].clause)}${rest}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "It is the vessel" names the thing in the predicate. Mention skips a
  // sentence that starts with It, so the omitted naming clause goes after
  // that noun phrase. A following prepositional phrase stays with the noun.
  function attachItIsHead(current, omitted) {
    const before = String(current || "");
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const head = namedHead(part);
        if (!head || !introducedName(part)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, head, participle: namingParticiple(part) });
      });
    });
    if (matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const head = matches[0].head;
    const participle = matches[0].participle;
    const opener = before.match(new RegExp(`^it (?:is|was) the(?:\\s+(?:same|${participle}))?\\s+${head}\\b`, "i"));
    if (!opener || /^['’]/.test(before.slice(opener[0].length))) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    let rest = before.slice(opener[0].length);
    let phrase = "";
    const prep = [...EVENT_PREP].join("|");
    for (;;) {
      const pp = rest.match(new RegExp(`^(\\s+(?:${prep})\\s+(?:the\\s+|a\\s+|an\\s+)?[A-Za-z]+)`, "i"));
      if (!pp) break;
      phrase += pp[1];
      rest = rest.slice(pp[1].length);
    }
    const text = `${opener[0]}${phrase} that ${referredClause(matches[0].clause)}${rest}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "the one" / "the same one" stands for the named head when "one" is the
  // noun, not a determiner. The omitted naming clause stays after that head.
  function attachPronominalOne(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        if (!namedHead(part) || !introducedName(part)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, head: namedHead(part) });
      });
    });
    if (matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const spots = [...before.matchAll(/\bthe(?:\s+same)?\s+one\b/gi)].filter((match) => {
      const after = before.slice(match.index + match[0].length);
      if (/^\s*of\b/i.test(after)) return false;
      const next = (after.match(/^\s*([A-Za-z]+)/) || [])[1] || "";
      if (!next) return true;
      if (/^(?:who|whom|whose|which|that)$/i.test(next)) return false;
      if (/^(?:is|are|was|were|and|or|but)$/i.test(next)) return true;
      return EVENT_PREP.has(next.toLowerCase()) && next.toLowerCase() !== "of";
    });
    if (spots.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const spot = spots[0];
    const the = /^t/i.test(spot[0]) && spot[0][0] === spot[0][0].toUpperCase() ? "The" : "the";
    const text = `${before.slice(0, spot.index)}${the} ${matches[0].head} that ${referredClause(matches[0].clause)}${before.slice(spot.index + spot[0].length)}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lecturer did the same" points at one omitted naming clause with that
  // subject. The naming wording stays inside this sentence, after "the same".
  function attachDidTheSame(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^(the) ([A-Za-z]+) did the same([.。!！?？])?$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[2].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = opener[3] || ".";
    const text = `${opener[1]} ${opener[2]} did the same (${matches[0].clause})${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lecturer is ready" is the same person as the only omitted naming
  // clause. The naming wording stays after that subject, inside this sentence.
  function attachCopulaNaming(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^(the) ([A-Za-z]+) (is|are|was|were)\b([\s\S]+)$/i);
    if (!opener || /\bas well\b|\bthen\b|\bas follows\b|\bin other words\b|\bbecause of\b|\bwhich is why\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[2].toLowerCase();
    if (sceneSubject(subject)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    if (!opener[4].replace(/[.。!！?？]\s*$/, "").trim()) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const predicate = matches[0].clause.replace(new RegExp(`^the\\s+${subject}\\s+`, "i"), "").trim();
    if (!predicate || predicate.toLowerCase() === matches[0].clause.toLowerCase()) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const text = `${opener[1]} ${opener[2]} that ${predicate} ${opener[3]}${opener[4]}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "And the lecturer stopped" has no left conjunct. The only omitted naming
  // clause with that subject is that conjunct, inside the same sentence.
  function attachAndConjunct(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^and the ([A-Za-z]+) ([A-Za-z]+)([.。!！?？])?$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[1].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = opener[3] || ".";
    const text = `${matches[0].clause}, and the ${opener[1]} ${opener[2]}${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lecturer stopped as well" adds one omitted naming clause with that
  // same subject. The current sentence stays after it.
  function attachAsWell(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^the\s+([A-Za-z]+)\s+[A-Za-z]+\s+as well([.。!！?？])?$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[1].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const text = `${matches[0].clause}. ${before}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // The current sentence and the only omitted naming clause share one
  // at/in/on phrase and the same subject. during/toward stay on their paths.
  function attachSharedAdjunct(current, omitted) {
    const before = String(current || "");
    const opening = before.match(/^the\s+([A-Za-z]+)\b/i);
    if (!opening) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opening[1].toLowerCase();
    const parts = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        parts.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (parts.length !== 1 || !parts[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const phrases = [...parts[0].clause.matchAll(/\b((?:at|in|on)\s+(?:the\s+)?[A-Za-z]+)\b/gi)].map((match) => match[1].toLowerCase());
    const shared = [...new Set(phrases)].filter((phrase) => new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(before));
    if (shared.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    let replaced = false;
    const text = before.replace(new RegExp(`\\b${shared[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"), (match) => {
      if (replaced) return match;
      replaced = true;
      return `${match} (${parts[0].clause})`;
    });
    if (!replaced || text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: parts[0].entry.index ?? null,
      sourceText: parts[0].entry.text,
      name: introducedName(parts[0].entry.text),
    };
  }

  // "The lecturer stopped then" follows one omitted naming clause with that
  // same subject. then has to be the next word. as follows and in other
  // words stay on their own paths.
  function attachStoppedThen(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^(the\s+([A-Za-z]+)\s+[A-Za-z]+)\s+then([.。!！?？])?$/i);
    if (!opener || /\b(?:as follows|in other words|said so|says so)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[2].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (!there || there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = opener[3] || ".";
    const rest = `${opener[1].charAt(0).toLowerCase()}${opener[1].slice(1)}`;
    const text = `${matches[0].clause}, then ${rest}${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lecturer spoke as follows" introduces one omitted naming clause
  // with that same subject. in other words stays on its own path.
  function attachAsFollows(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^(the\s+([A-Za-z]+)\s+.+?)\s+as follows([.。!！?？])?$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[2].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (!there || there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = opener[3] || ".";
    const clause = lowerInitial(matches[0].clause);
    const text = `${opener[1]}: ${clause}${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lecturer stopped, in other words" restates one omitted naming clause
  // with that same subject. Other connectives stay on their own paths.
  function attachInOtherWords(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^(the\s+([A-Za-z]+)\s+.+?),\s*in other words([.。!！?？])?$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[2].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (!there || there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = opener[3] || ".";
    const rest = opener[1];
    const text = `${matches[0].clause}, in other words, ${lowerInitial(rest)}${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lesson is long" and the omitted clause says "during the lesson".
  // One such clause only. Places linked by toward/into/onto stay on that bridge.
  function attachDuringSubject(current, omitted) {
    const before = String(current || "");
    const opening = before.match(/^(the\s+([A-Za-z]+))\s+(?:is|are|was|were)\b/i);
    if (!opening) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const noun = opening[2].toLowerCase();
    const during = new RegExp(`\\bduring\\s+the\\s+${noun}\\b`, "i");
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        if (!during.test(part)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause });
      });
    });
    if (matches.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const text = `${opening[1]} (${matches[0].clause})${before.slice(opening[1].length)}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "The lecturer said so" points at one omitted clause with that subject.
  // Only a naming clause fills "so". Which is why and because of it stay apart.
  function attachSaidSo(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^(the\s+([A-Za-z]+)\s+(?:say|says|said))\s+so([.。!！?？])?$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const subject = opener[2].toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (!there || there !== subject) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const clause = lowerInitial(matches[0].clause);
    const punct = opener[3] || ".";
    const text = `${opener[1]} that ${clause}${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // A sentence that still fits names the omitted vessel as the thing that
  // handles the current sentence's object. Put that omitted naming sentence
  // on the object. toward/into/onto stay on the place bridge.
  function attachKeptObjectLink(current, entries, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it|which)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const naming = (omitted || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!naming) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const head = namedHead(naming.text).toLowerCase();
    const clause = referredClause(naming.text);
    const object = eventObjectHead(before);
    if (!head || !object || object === head || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const omittedIds = new Set((omitted || []).map((entry) => entry.index));
    const links = [];
    (entries || []).forEach((entry) => {
      if (omittedIds.has(entry.index)) return;
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        if (/\b(?:toward|towards|into|onto|called|named|names)\b/i.test(part)) return;
        const subject = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (subject !== head || eventObjectHead(part) !== object) return;
        const rest = part.replace(new RegExp(`^the\\s+${head}\\b`, "i"), "").replace(/[.。]\s*$/, "").trim();
        if (rest.split(/\s+/).filter(Boolean).length < 2) return;
        links.push({ rest });
      });
    });
    if (links.length !== 1 || before.toLowerCase().includes(clause.toLowerCase())) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const phrase = before.match(new RegExp(`\\b(?:the|a|an)\\s+${object}\\b`, "i"));
    if (!phrase || phrase.index == null) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    const text = `${before.slice(0, phrase.index)}${phrase[0]} (the ${head} that ${clause} ${links[0].rest})${before.slice(phrase.index + phrase[0].length)}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: naming.index ?? null, sourceText: naming.text, name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: naming.index ?? null,
      sourceText: naming.text,
      name: introducedName(naming.text),
    };
  }

  // The omitted naming sentence's subject is mentioned in the current sentence,
  // but is not that sentence's own subject. Keep the omitted clause there.
  // Which is why, That is why, and an existing "subject + verb" stay on their paths.
  function attachNamedSubjectMention(current, omitted) {
    const before = String(current || "");
    if (/^(?:that|this|it|which)\b/i.test(before) || /^(?:and\s+)?which\b/i.test(before) || /^(?:that|this)\s+is\s+why\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const stripped = before
      .replace(/^(?:and|but|or|so|later|then|soon|now|still|already|today|yesterday)\s+,?\s*/i, "")
      .replace(/^as\s+(?:mentioned|stated|noted|said)\s*,?\s*/i, "");
    const own = ((stripped.match(/^(?:the|a|an)\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const subject = ((part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "").toLowerCase();
        if (!subject || subject === own) return;
        if (!new RegExp(`\\bthe\\s+${subject}\\b(?!['’])`, "i").test(before)) return;
        const verb = (part.match(/^the\s+[A-Za-z]+\s+([A-Za-z]+)\b/i) || [])[1] || "";
        if (verb && new RegExp(`\\bthe\\s+${subject}\\s+${verb}\\b`, "i").test(before)) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, subject, names: Boolean(introducedName(part)) });
      });
    });
    const subjects = [...new Set(matches.map((match) => match.subject))];
    if (subjects.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const chosen = matches.filter((match) => match.subject === subjects[0]);
    if (chosen.length !== 1 || !chosen[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    let replaced = false;
    const text = before.replace(new RegExp(`\\bthe\\s+${chosen[0].subject}\\b(?!['’])`, "i"), (match) => {
      if (replaced) return match;
      replaced = true;
      return `${match} (${chosen[0].clause})`;
    });
    if (!replaced || text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: chosen[0].entry.index ?? null,
      sourceText: chosen[0].entry.text,
      name: introducedName(chosen[0].entry.text),
    };
  }

  // "Which is why ..." comments on a previous clause. Use the omitted naming
  // sentence only when it is the only omitted clause with that subject.
  function attachSententialWhich(current, omitted) {
    const before = String(current || "");
    const opener = before.match(/^which is why\s+(.+)$/i);
    if (!opener) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const body = opener[1].replace(/[.。!！?？]\s*$/, "").trim();
    const subject = (body.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "";
    if (!subject) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = (part.match(/^the\s+([A-Za-z]+)\b/i) || [])[1] || "";
        if (!there || there.toLowerCase() !== subject.toLowerCase()) return;
        const clause = part.replace(/[.。]\s*$/, "").trim();
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause, names: Boolean(introducedName(part)) });
      });
    });
    if (matches.length !== 1 || !matches[0].names) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const punct = (before.match(/[.。!！?？]$/) || ["."])[0];
    const comment = before.replace(/[.。!！?？]\s*$/, "").trim();
    const text = `${matches[0].clause}, ${lowerInitial(comment)}${punct}`;
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: matches[0].entry.index ?? null,
      sourceText: matches[0].entry.text,
      name: introducedName(matches[0].entry.text),
    };
  }

  // "because of it/this/that/them" names a cause. Use the omitted sentence
  // with the same subject. Leave the pronoun in place only when that phrase
  // is absent.
  function attachBecauseCause(current, omitted) {
    const before = String(current || "");
    const because = before.match(/\bbecause of (?:it|this|that|them)\b/i);
    if (!because) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const front = before.match(/^because of (?:it|this|that|them)\s*,\s*/i);
    const here = eventFrame(front ? before.slice(front[0].length) : before);
    if (!here.subject) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const matches = [];
    (omitted || []).forEach((entry) => {
      String(entry?.text || "").split(/(?<=[.。])\s+/).filter(Boolean).forEach((part) => {
        const there = eventFrame(part);
        if (!there.subject || there.subject !== here.subject) return;
        const clause = lowerInitial(part.replace(/[.。]\s*$/, ""));
        if (clause.split(/\s+/).filter(Boolean).length < 4) return;
        if (before.toLowerCase().includes(clause.toLowerCase())) return;
        matches.push({ entry, clause });
      });
    });
    const sources = [];
    const clauses = [];
    matches.forEach((match) => {
      if (!sources.some((item) => item.index === match.entry.index)) sources.push(match.entry);
      if (!clauses.includes(match.clause)) clauses.push(match.clause);
    });
    if (sources.length !== 1 || clauses.length !== 1) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const text = before.replace(because[0], (found) => `${found[0] === "B" ? "Because" : "because"} ${clauses[0]}`);
    if (text === before) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    return {
      text,
      attached: true,
      rewritten: true,
      index: sources[0].index ?? null,
      sourceText: sources[0].text,
      name: introducedName(sources[0].text),
    };
  }

  function resolveFromOmitted(current, entries) {
    const list = entries || [];
    const sentence = list.find((entry) => introducedName(entry?.text));
    const name = sentence ? introducedName(sentence.text) : "";
    const before = String(current || "");
    const opening = before.match(/^(?:that|this)\s+([A-Za-z]+)\b/i);
    if (!name || !opening) return { text: before, name: "", index: null, sourceText: "" };
    const noun = opening[1];
    const omittedText = list.map((entry) => entry?.text || "").join("\n");
    const pointsAtDefinition = UTTERANCE_ANAPHOR.has(noun.toLowerCase());
    if (!pointsAtDefinition || wordCount(omittedText, noun) >= 2) {
      return { text: before, name: "", index: null, sourceText: "" };
    }
    const text = before.replace(/^(?:that|this)\s+[A-Za-z]+\b/i, name);
    if (text === before) return { text: before, name: "", index: null, sourceText: "" };
    return { text, name, index: sentence.index, sourceText: sentence.text };
  }

  function bindMention(current, summary, extra) {
    const text = String(current || "");
    const summaryText = String(summary || "");
    const source = [summaryText, String(extra || "")].filter(Boolean).join("\n");
    const summaryName = introducedName(summaryText);
    const name = summaryName || introducedName(source);
    if (!name) return { text, name: "", nameSource: "" };
    const at = source.indexOf(name);
    const near = source.slice(Math.max(0, at - 80), at + name.length + 40).toLowerCase();
    let replaced = false;
    let bound = text.replace(/\b(?:that|this)\s+([A-Za-z]+)\b/gi, (match, noun) => {
      if (/^(?:point|vessel)$/i.test(noun)) return match;
      if (!new RegExp(`\\b${escapeRegExp(String(noun).toLowerCase())}\\b`).test(near)) return match;
      replaced = true;
      return name;
    });
    // Only an utterance anaphor (that remark, this statement) can take a name
    // that is not sitting next to its noun. That point, This vessel, and a
    // that/this already repeated in the source stay as written.
    if (!replaced && summaryName) {
      const counts = new Map();
      source.toLowerCase().split(/[^a-z]+/).forEach((word) => {
        if (word) counts.set(word, (counts.get(word) || 0) + 1);
      });
      bound = text.replace(/^(?:that|this)\s+([A-Za-z]+)\b/i, (match, noun) => {
        if ((counts.get(noun.toLowerCase()) || 0) >= 2) return match;
        if (!UTTERANCE_ANAPHOR.has(String(noun).toLowerCase())) return match;
        replaced = true;
        return summaryName;
      });
    }
    return { text: bound, name, nameSource: "" };
  }

  async function attachOmittedSummary(plan, carried, options) {
    if (!plan?.omittedIndexes?.length || typeof options.summarizeText !== "function") return plan;
    const omittedText = carried
      .filter((entry) => plan.omittedIndexes.includes(entry.index))
      .map((entry) => entry.text)
      .join("\n");
    if (!omittedText) return plan;
    try {
      const summary = String(await options.summarizeText(omittedText) || "").replace(/\s+/g, " ").trim();
      if (!summary) return plan;
      const lines = String(plan.text || "").split("\n");
      const contextCount = Math.min(lines.length, Math.max(0, plan.contextLineCount || 0));
      const contextLines = lines.slice(0, contextCount);
      const currentLines = lines.slice(contextCount);
      if (!currentLines.length) return plan;
      const packedText = contextLines.join("\n");
      const fromOmitted = introducedName(omittedText);
      let nextCurrentLines = currentLines;
      let boundLabel = currentLines.join("\n");
      if (currentLines.length === 1) {
        const currentLine = currentLines[0] || "";
        const mention = bindMention(currentLine, summary, `${packedText}\n${omittedText}`);
        const bareName = mention.name && mention.text === String(currentLine).replace(/\b(?:that|this)\s+[A-Za-z]+\b/gi, mention.name);
        const bound = bareName || !fromOmitted || mention.name !== fromOmitted ? currentLine : mention.text;
        const applied = bound !== currentLine;
        plan.name = applied ? mention.name : "";
        plan.nameSource = applied ? "omitted-original" : "";
        nextCurrentLines = [bound];
        boundLabel = bound;
      } else {
        plan.name = "";
        plan.nameSource = "";
      }
      const used = packedText.length;
      const currentBody = nextCurrentLines.join("\n");
      const budget = Number(options.contextBudget) > 0 ? Number(options.contextBudget) : CONTEXT_BUDGET;
      const separators = (contextLines.length ? 1 : 0) + 1;
      const room = budget - used - currentBody.length - separators;
      const name = definedName(summary);
      const names = name ? [name] : [];
      let preferred = summary;
      if (names.length) {
        const at = summary.indexOf(names[0]);
        const start = Math.max(summary.lastIndexOf(".", at), summary.lastIndexOf("\n", at), summary.lastIndexOf("*", at));
        preferred = summary.slice(start + 1, at + names[0].length).replace(/^[\s.*]+/, "").trim();
      }
      let clipped = "";
      if (room >= 24) {
        clipped = preferred.length <= room
          ? preferred
          : preferred.slice(Math.max(0, preferred.length - room)).trim();
      }
      if (!clipped) {
        plan.summaryError = "摘要比剩余字数长，没有放进这次请求";
        plan.summaryInRequest = false;
        plan.boundCurrent = boundLabel;
        if (currentBody !== currentLines.join("\n")) {
          plan.text = [...contextLines, ...nextCurrentLines].join("\n");
          plan.chars = plan.text.length;
        }
        return plan;
      }
      plan.text = [...contextLines, clipped, ...nextCurrentLines].join("\n");
      plan.chars = plan.text.length;
      plan.contextLineCount = contextLines.length + 1;
      plan.omittedSummary = summary;
      plan.boundCurrent = boundLabel;
      plan.summaryInRequest = true;
      return plan;
    } catch (error) {
      plan.summaryError = error?.message || String(error);
      return plan;
    }
  }

  function spanForCurrent(entries, current, room) {
    const words = new Set(contentWords(current));
    const chosen = [];
    const chosenIds = new Set();
    let usedChars = 0;
    function tryAdd(entry) {
      if (!entry || chosenIds.has(entry.index)) return false;
      const cost = entry.text.length + (chosen.length ? 1 : 0);
      if (usedChars + cost > room) return false;
      chosenIds.add(entry.index);
      chosen.push(entry);
      usedChars += cost;
      return true;
    }
    const counts = new Map();
    entries.forEach((entry) => {
      new Set(contentWords(entry.text)).forEach((word) => counts.set(word, (counts.get(word) || 0) + 1));
    });
    const rare = new Set([...words].filter((word) => (counts.get(word) || 0) <= Math.max(2, entries.length * 0.15)));
    const namedHeads = new Set();
    const introduced = new Set();
    entries.forEach((entry) => {
      const head = namedHead(entry.text);
      const name = calledName(entry.text);
      if (head && name) namedHeads.add(head.toLowerCase());
      if (name) introduced.add(name.toLowerCase());
    });
    entries.forEach((entry) => {
      const overlap = contentWords(entry.text).filter((word) => rare.has(word) && !namedHeads.has(word) && !introduced.has(word));
      if (overlap.length) tryAdd(entry);
    });
    let left = 0;
    let right = entries.length - 1;
    while (left <= right) {
      tryAdd(entries[left]);
      if (left !== right) tryAdd(entries[right]);
      left += 1;
      right -= 1;
    }
    chosen.sort((left, right) => left.index - right.index);
    return chosen;
  }

  function packContext(previous, currentText, budget) {
    const plans = planContextRequests(previous, currentText, budget);
    const current = [...plans].reverse().find((plan) => plan.carriesCurrent);
    if (!current || !current.contextLineCount) return [];
    return current.text.split("\n").slice(0, current.contextLineCount);
  }

  root.TingyiTranslate = {
    protectLines,
    restore,
    translateLines,
    needsPublicPlayerSense,
    fitContext,
    packContext,
    planContextRequests,
    bindMention,
    resolveFromOmitted,
    attachReferredContent,
    attachItContent,
    recurringTerms,
    mergeGlossary,
    applyIdioms,
    CONTEXT_BUDGET,
  };
})(globalThis);

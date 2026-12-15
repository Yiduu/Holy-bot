/* Home carousel: verse and community numbers share one card that swaps by itself.
   Slides: verse, members, verse, live now, verse, sessions this week.
   The pictures are flat navy-and-gold scenes drawn for the Holy brand. */
(function () {
  'use strict';

  const ART = {"ladder": "<svg viewBox=\"0 0 358 196\" preserveAspectRatio=\"xMidYMid slice\" aria-hidden=\"true\" focusable=\"false\"><defs><linearGradient id=\"gA\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#34406A\"/><stop offset=\"1\" stop-color=\"#171B2B\"/></linearGradient><radialGradient id=\"gAg\" cx=\"0.74\" cy=\"0.55\" r=\"0.55\"><stop offset=\"0\" stop-color=\"#C9A84C\" stop-opacity=\"0.38\"/><stop offset=\"1\" stop-color=\"#C9A84C\" stop-opacity=\"0\"/></radialGradient></defs><rect width=\"358\" height=\"196\" fill=\"url(#gA)\"/><rect width=\"358\" height=\"196\" fill=\"url(#gAg)\"/><rect x=\"232\" y=\"-4\" width=\"8\" height=\"206\" fill=\"#B58A2F\"/><rect x=\"304\" y=\"-4\" width=\"8\" height=\"206\" fill=\"#B58A2F\"/><rect x=\"240\" y=\"84\" width=\"64\" height=\"7\" fill=\"#B58A2F\"/><rect x=\"240\" y=\"120\" width=\"64\" height=\"7\" fill=\"#B58A2F\"/><rect x=\"240\" y=\"156\" width=\"64\" height=\"7\" fill=\"#B58A2F\"/><rect x=\"240\" y=\"188\" width=\"64\" height=\"7\" fill=\"#B58A2F\"/><rect x=\"241\" y=\"44\" width=\"62\" height=\"8\" rx=\"2\" fill=\"none\" stroke=\"#F2D98A\" stroke-opacity=\"0.55\" stroke-dasharray=\"5 4\"/><path d=\"M258 118 L252 90M286 118 L292 90\" stroke=\"#E8CF84\" stroke-width=\"8\" stroke-linecap=\"round\" fill=\"none\"/><path d=\"M264 152 L256 172 L262 190M280 152 L284 168 L282 186\" stroke=\"#6C78A8\" stroke-width=\"10\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/><path d=\"M254 116 Q272 108 290 116 L294 156 L250 156 Z\" fill=\"#E8CF84\"/><circle cx=\"272\" cy=\"103\" r=\"8\" fill=\"#D9A877\"/><path d=\"M264 101 Q266 92 273 92 Q281 92 280 101 Q272 97 264 101Z\" fill=\"#1A1200\"/><rect x=\"-2\" y=\"50\" width=\"62\" height=\"38\" rx=\"3\" fill=\"#4A5686\"/><rect x=\"58\" y=\"50\" width=\"7\" height=\"38\" fill=\"#F3EEE2\"/><path d=\"M80 52 L86 32M90 51 L100 32M100 54 L114 38\" stroke=\"#D9A877\" stroke-width=\"9\" stroke-linecap=\"round\" fill=\"none\"/><ellipse cx=\"84\" cy=\"69\" rx=\"20\" ry=\"19\" fill=\"#D9A877\"/><path d=\"M92 58 L122 56M90 80 L122 61\" stroke=\"#D9A877\" stroke-width=\"10\" stroke-linecap=\"round\" fill=\"none\"/><rect x=\"112\" y=\"50\" width=\"72\" height=\"8\" rx=\"2\" fill=\"#F2D98A\"/></svg>", "members": "<svg viewBox=\"0 0 358 196\" preserveAspectRatio=\"xMidYMid slice\" aria-hidden=\"true\" focusable=\"false\"><defs><linearGradient id=\"gM\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#34406A\"/><stop offset=\"1\" stop-color=\"#171B2B\"/></linearGradient><radialGradient id=\"gMg\" cx=\"0.5\" cy=\"0.6\" r=\"0.55\"><stop offset=\"0\" stop-color=\"#C9A84C\" stop-opacity=\"0.38\"/><stop offset=\"1\" stop-color=\"#C9A84C\" stop-opacity=\"0\"/></radialGradient></defs><rect width=\"358\" height=\"196\" fill=\"url(#gM)\"/><rect width=\"358\" height=\"196\" fill=\"url(#gMg)\"/><path d=\"M44 78 Q179 20 314 78\" fill=\"none\" stroke=\"#E8CF84\" stroke-opacity=\"0.35\" stroke-dasharray=\"4 5\"/><circle cx=\"60\" cy=\"40\" r=\"2.2\" fill=\"#F2D98A\" fill-opacity=\"0.8\"/><circle cx=\"300\" cy=\"34\" r=\"2.6\" fill=\"#F2D98A\" fill-opacity=\"0.8\"/><circle cx=\"116\" cy=\"22\" r=\"1.6\" fill=\"#F2D98A\" fill-opacity=\"0.6\"/><circle cx=\"246\" cy=\"20\" r=\"1.8\" fill=\"#F2D98A\" fill-opacity=\"0.6\"/><path d=\"M26 196 Q28 148 70 142 Q112 148 114 196Z\" fill=\"#4A5686\"/><circle cx=\"70\" cy=\"118\" r=\"12\" fill=\"#B9825A\"/><path d=\"M58 116 Q58 102 70 102 Q82 102 82 116 Q76 110 58 116Z\" fill=\"#1A1200\"/><circle cx=\"66\" cy=\"119\" r=\"1.3\" fill=\"#1A1200\"/><circle cx=\"74\" cy=\"119\" r=\"1.3\" fill=\"#1A1200\"/><path d=\"M65 125 Q70 129 75 125\" stroke=\"#1A1200\" stroke-width=\"1.4\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M244 196 Q246 148 288 142 Q330 148 332 196Z\" fill=\"#6C78A8\"/><circle cx=\"288\" cy=\"98\" r=\"6\" fill=\"#5A3A1E\"/><circle cx=\"288\" cy=\"118\" r=\"12\" fill=\"#E7BE97\"/><path d=\"M276 116 Q276 102 288 102 Q300 102 300 116 Q294 110 276 116Z\" fill=\"#5A3A1E\"/><circle cx=\"284\" cy=\"119\" r=\"1.3\" fill=\"#1A1200\"/><circle cx=\"292\" cy=\"119\" r=\"1.3\" fill=\"#1A1200\"/><path d=\"M283 125 Q288 129 293 125\" stroke=\"#7A3B2A\" stroke-width=\"1.4\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M92 196 Q96 140 125 134 Q154 140 158 196Z\" fill=\"#E8CF84\"/><ellipse cx=\"125\" cy=\"112\" rx=\"16\" ry=\"18\" fill=\"#1A1200\"/><circle cx=\"125\" cy=\"112\" r=\"12\" fill=\"#E7BE97\"/><path d=\"M113 108 Q116 96 127 97 Q138 99 137 110 Q130 104 113 108Z\" fill=\"#1A1200\"/><circle cx=\"121\" cy=\"113\" r=\"1.3\" fill=\"#1A1200\"/><circle cx=\"129\" cy=\"113\" r=\"1.3\" fill=\"#1A1200\"/><path d=\"M120 119 Q125 123 130 119\" stroke=\"#7A3B2A\" stroke-width=\"1.4\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M200 196 Q204 144 233 138 Q262 144 266 196Z\" fill=\"#B58A2F\"/><circle cx=\"233\" cy=\"108\" r=\"17\" fill=\"#1A1200\"/><circle cx=\"233\" cy=\"114\" r=\"12\" fill=\"#8A5A3C\"/><circle cx=\"229\" cy=\"115\" r=\"1.3\" fill=\"#1A1200\"/><circle cx=\"237\" cy=\"115\" r=\"1.3\" fill=\"#1A1200\"/><path d=\"M228 121 Q233 125 238 121\" stroke=\"#1A1200\" stroke-width=\"1.4\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M140 196 Q144 130 179 124 Q214 130 218 196Z\" fill=\"#2A3150\"/><path d=\"M167 126 L179 150 L191 126Z\" fill=\"#F3EEE2\"/><circle cx=\"179\" cy=\"102\" r=\"14\" fill=\"#D9A877\"/><path d=\"M164 100 Q165 84 180 84 Q195 84 194 100 Q187 93 164 100Z\" fill=\"#1A1200\"/><circle cx=\"174\" cy=\"104\" r=\"1.5\" fill=\"#1A1200\"/><circle cx=\"184\" cy=\"104\" r=\"1.5\" fill=\"#1A1200\"/><path d=\"M173 110 Q179 115 185 110\" stroke=\"#7A3B2A\" stroke-width=\"1.6\" fill=\"none\" stroke-linecap=\"round\"/></svg>", "call": "<svg viewBox=\"0 0 358 196\" preserveAspectRatio=\"xMidYMid slice\" aria-hidden=\"true\" focusable=\"false\"><defs><linearGradient id=\"gB\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#34406A\"/><stop offset=\"1\" stop-color=\"#171B2B\"/></linearGradient><clipPath id=\"cB\"><rect x=\"124\" y=\"18\" width=\"110\" height=\"228\" rx=\"15\"/></clipPath></defs><rect width=\"358\" height=\"196\" fill=\"url(#gB)\"/><ellipse cx=\"179\" cy=\"104\" rx=\"140\" ry=\"84\" fill=\"#C9A84C\" fill-opacity=\"0.1\"/><rect x=\"22\" y=\"24\" width=\"54\" height=\"54\" rx=\"15\" fill=\"none\" stroke=\"#C9A84C\" stroke-opacity=\"0.3\" stroke-width=\"2\"/><rect x=\"286\" y=\"18\" width=\"56\" height=\"26\" rx=\"13\" fill=\"#C9A84C\" fill-opacity=\"0.18\"/><circle cx=\"40\" cy=\"128\" r=\"22\" fill=\"#C9A84C\" fill-opacity=\"0.14\"/><rect x=\"288\" y=\"100\" width=\"44\" height=\"44\" rx=\"13\" fill=\"none\" stroke=\"#C9A84C\" stroke-opacity=\"0.3\" stroke-width=\"2\"/><circle cx=\"320\" cy=\"170\" r=\"12\" fill=\"#C9A84C\" fill-opacity=\"0.16\"/><path d=\"M120 84 L104 88M120 106 L102 110M120 128 L104 130M120 148 L106 148\" stroke=\"#C48B63\" stroke-width=\"11\" stroke-linecap=\"round\" fill=\"none\"/><path d=\"M238 150 L254 108\" stroke=\"#C48B63\" stroke-width=\"12\" stroke-linecap=\"round\" fill=\"none\"/><rect x=\"118\" y=\"12\" width=\"122\" height=\"240\" rx=\"20\" fill=\"#0D0F14\" stroke=\"#B58A2F\" stroke-width=\"2\"/><g clip-path=\"url(#cB)\"><rect x=\"124\" y=\"18\" width=\"110\" height=\"94\" fill=\"#2A3150\"/><rect x=\"124\" y=\"112\" width=\"110\" height=\"140\" fill=\"#C9A84C\"/><ellipse cx=\"179\" cy=\"52\" rx=\"17\" ry=\"19\" fill=\"#1A1200\"/><path d=\"M146 112 Q148 84 179 80 Q210 84 212 112Z\" fill=\"#F2D98A\"/><path d=\"M203 94 L214 68\" stroke=\"#E7BE97\" stroke-width=\"8\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"215\" cy=\"63\" r=\"6\" fill=\"#E7BE97\"/><circle cx=\"179\" cy=\"56\" r=\"12\" fill=\"#E7BE97\"/><path d=\"M166 52 Q170 36 186 38 Q196 42 192 55 Q184 45 166 52Z\" fill=\"#1A1200\"/><circle cx=\"175\" cy=\"55\" r=\"1.4\" fill=\"#1A1200\"/><circle cx=\"183\" cy=\"55\" r=\"1.4\" fill=\"#1A1200\"/><path d=\"M174 61 Q179 66 184 61\" stroke=\"#7A3B2A\" stroke-width=\"1.5\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M138 196 Q142 162 179 156 Q216 162 220 196Z\" fill=\"#2A3150\"/><path d=\"M168 158 L179 178 L190 158Z\" fill=\"#F3EEE2\"/><path d=\"M206 176 L214 152\" stroke=\"#2A3150\" stroke-width=\"9\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"215\" cy=\"147\" r=\"6\" fill=\"#B9825A\"/><circle cx=\"179\" cy=\"138\" r=\"12\" fill=\"#B9825A\"/><path d=\"M167 136 Q168 122 180 122 Q192 122 191 136 Q186 130 167 136Z\" fill=\"#1A1200\"/><circle cx=\"175\" cy=\"138\" r=\"1.4\" fill=\"#1A1200\"/><circle cx=\"183\" cy=\"138\" r=\"1.4\" fill=\"#1A1200\"/><path d=\"M173 144 Q179 149 185 144\" stroke=\"#1A1200\" stroke-width=\"1.5\" fill=\"none\" stroke-linecap=\"round\"/><circle cx=\"146\" cy=\"182\" r=\"8\" fill=\"#0D0F14\" fill-opacity=\"0.6\"/><circle cx=\"168\" cy=\"182\" r=\"8\" fill=\"#0D0F14\" fill-opacity=\"0.6\"/><circle cx=\"190\" cy=\"182\" r=\"8\" fill=\"#0D0F14\" fill-opacity=\"0.6\"/><circle cx=\"212\" cy=\"182\" r=\"8\" fill=\"#D4574A\"/></g><circle cx=\"134\" cy=\"28\" r=\"3\" fill=\"#1A1F30\"/></svg>", "live": "<svg viewBox=\"0 0 358 196\" preserveAspectRatio=\"xMidYMid slice\" aria-hidden=\"true\" focusable=\"false\"><defs><linearGradient id=\"gL\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#34406A\"/><stop offset=\"1\" stop-color=\"#171B2B\"/></linearGradient><radialGradient id=\"gLg\" cx=\"0.5\" cy=\"0.5\" r=\"0.5\"><stop offset=\"0\" stop-color=\"#C9A84C\" stop-opacity=\"0.35\"/><stop offset=\"1\" stop-color=\"#C9A84C\" stop-opacity=\"0\"/></radialGradient></defs><rect width=\"358\" height=\"196\" fill=\"url(#gL)\"/><circle cx=\"179\" cy=\"90\" r=\"120\" fill=\"url(#gLg)\"/><path d=\"M84 72Q72 86 84 100M68 60Q48 86 68 112M274 72Q286 86 274 100M290 60Q310 86 290 112\" stroke=\"#E8CF84\" stroke-opacity=\"0.5\" stroke-width=\"2\" stroke-linecap=\"round\" fill=\"none\"/><rect x=\"96\" y=\"30\" width=\"166\" height=\"108\" rx=\"9\" fill=\"#0D0F14\" stroke=\"#B58A2F\" stroke-width=\"2\"/><rect x=\"102\" y=\"36\" width=\"74\" height=\"44\" fill=\"#2A3150\"/><circle cx=\"139\" cy=\"54\" r=\"8\" fill=\"#E7BE97\"/><path d=\"M121 80Q139 62 157 80Z\" fill=\"#E8CF84\"/><rect x=\"182\" y=\"36\" width=\"74\" height=\"44\" fill=\"#C9A84C\"/><circle cx=\"219\" cy=\"54\" r=\"8\" fill=\"#B9825A\"/><path d=\"M201 80Q219 62 237 80Z\" fill=\"#2A3150\"/><rect x=\"102\" y=\"86\" width=\"74\" height=\"44\" fill=\"#4A5686\"/><circle cx=\"139\" cy=\"104\" r=\"8\" fill=\"#D9A877\"/><path d=\"M121 130Q139 112 157 130Z\" fill=\"#F3EEE2\"/><rect x=\"182\" y=\"86\" width=\"74\" height=\"44\" fill=\"#B58A2F\"/><circle cx=\"219\" cy=\"104\" r=\"8\" fill=\"#8A5A3C\"/><path d=\"M201 130Q219 112 237 130Z\" fill=\"#2A3150\"/><path d=\"M80 138H278L268 152H90Z\" fill=\"#34406A\" stroke=\"#B58A2F\" stroke-width=\"2\" stroke-linejoin=\"round\"/><rect x=\"150\" y=\"142\" width=\"58\" height=\"4\" rx=\"2\" fill=\"#B58A2F\" fill-opacity=\"0.6\"/><rect x=\"205\" y=\"6\" width=\"58\" height=\"22\" rx=\"11\" fill=\"#E8715B\" fill-opacity=\"0.2\" stroke=\"#E8715B\"/><circle cx=\"219\" cy=\"17\" r=\"4\" fill=\"#E8715B\"/><text x=\"229\" y=\"21\" fill=\"#F6A494\" font-family=\"Lato, sans-serif\" font-size=\"11\" font-weight=\"700\" letter-spacing=\"1\">LIVE</text><path d=\"M30 196Q32 168 52 162Q72 168 74 196Z\" fill=\"#E8CF84\"/><circle cx=\"52\" cy=\"150\" r=\"10\" fill=\"#E7BE97\"/><path d=\"M42 148Q43 138 52 138Q61 138 62 148Q56 143 42 148Z\" fill=\"#1A1200\"/><path d=\"M286 196Q288 168 308 162Q328 168 330 196Z\" fill=\"#6C78A8\"/><circle cx=\"308\" cy=\"150\" r=\"10\" fill=\"#B9825A\"/><path d=\"M298 148Q299 138 308 138Q317 138 318 148Q312 143 298 148Z\" fill=\"#1A1200\"/></svg>", "lamp": "<svg viewBox=\"0 0 358 196\" preserveAspectRatio=\"xMidYMid slice\" aria-hidden=\"true\" focusable=\"false\"><defs><linearGradient id=\"gC\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#171B2B\"/><stop offset=\"1\" stop-color=\"#34406A\"/></linearGradient><radialGradient id=\"gCg\" cx=\"0.5\" cy=\"0.5\" r=\"0.5\"><stop offset=\"0\" stop-color=\"#FFE9A8\" stop-opacity=\"0.5\"/><stop offset=\"1\" stop-color=\"#FFE9A8\" stop-opacity=\"0\"/></radialGradient></defs><rect width=\"358\" height=\"196\" fill=\"url(#gC)\"/><circle cx=\"40\" cy=\"22\" r=\"1.6\" fill=\"#F3EEE2\" fill-opacity=\"0.7\"/><circle cx=\"120\" cy=\"14\" r=\"1.2\" fill=\"#F3EEE2\" fill-opacity=\"0.6\"/><circle cx=\"198\" cy=\"30\" r=\"1.6\" fill=\"#F3EEE2\" fill-opacity=\"0.7\"/><circle cx=\"270\" cy=\"16\" r=\"1.3\" fill=\"#F3EEE2\" fill-opacity=\"0.6\"/><circle cx=\"330\" cy=\"38\" r=\"1.6\" fill=\"#F3EEE2\" fill-opacity=\"0.7\"/><circle cx=\"300\" cy=\"70\" r=\"1.1\" fill=\"#F3EEE2\" fill-opacity=\"0.5\"/><path d=\"M0 120Q70 92 150 114T300 102T358 110V196H0Z\" fill=\"#1F2542\"/><path d=\"M0 142Q90 118 180 142T358 130V196H0Z\" fill=\"#171B2E\"/><path d=\"M170 196L196 128L216 128L270 196Z\" fill=\"#3A4268\"/><path d=\"M104 92L190 132L274 196L120 196Z\" fill=\"#E8CF84\" fill-opacity=\"0.16\"/><ellipse cx=\"206\" cy=\"152\" rx=\"4\" ry=\"7\" fill=\"#E8CF84\" fill-opacity=\"0.7\"/><ellipse cx=\"220\" cy=\"166\" rx=\"4\" ry=\"7\" fill=\"#E8CF84\" fill-opacity=\"0.6\"/><ellipse cx=\"212\" cy=\"178\" rx=\"4\" ry=\"7\" fill=\"#E8CF84\" fill-opacity=\"0.5\"/><ellipse cx=\"232\" cy=\"188\" rx=\"4\" ry=\"7\" fill=\"#E8CF84\" fill-opacity=\"0.4\"/><circle cx=\"88\" cy=\"82\" r=\"78\" fill=\"url(#gCg)\"/><circle cx=\"88\" cy=\"46\" r=\"9\" fill=\"none\" stroke=\"#C9A84C\" stroke-width=\"3\"/><rect x=\"76\" y=\"58\" width=\"24\" height=\"36\" rx=\"11\" fill=\"#FFE9A8\" fill-opacity=\"0.22\" stroke=\"#E8CF84\" stroke-width=\"2\"/><path d=\"M88 66Q81 78 88 90Q95 78 88 66Z\" fill=\"#FFE9A8\"/><path d=\"M72 94H104L100 112H76Z\" fill=\"#B58A2F\"/></svg>", "sessions": "<svg viewBox=\"0 0 358 196\" preserveAspectRatio=\"xMidYMid slice\" aria-hidden=\"true\" focusable=\"false\"><defs><linearGradient id=\"gS\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#34406A\"/><stop offset=\"1\" stop-color=\"#171B2B\"/></linearGradient><radialGradient id=\"gSg\" cx=\"0.5\" cy=\"0.5\" r=\"0.5\"><stop offset=\"0\" stop-color=\"#C9A84C\" stop-opacity=\"0.32\"/><stop offset=\"1\" stop-color=\"#C9A84C\" stop-opacity=\"0\"/></radialGradient></defs><rect width=\"358\" height=\"196\" fill=\"url(#gS)\"/><circle cx=\"179\" cy=\"96\" r=\"120\" fill=\"url(#gSg)\"/><rect x=\"92\" y=\"26\" width=\"174\" height=\"146\" rx=\"14\" fill=\"#EFE7D2\"/><path d=\"M92 40a14 14 0 0 1 14-14h146a14 14 0 0 1 14 14v18H92Z\" fill=\"#B58A2F\"/><circle cx=\"124\" cy=\"26\" r=\"5\" fill=\"#0D0F14\"/><circle cx=\"234\" cy=\"26\" r=\"5\" fill=\"#0D0F14\"/><g fill=\"#9C9378\"><circle cx=\"112\" cy=\"76\" r=\"3\"/><circle cx=\"136\" cy=\"76\" r=\"3\"/><circle cx=\"160\" cy=\"76\" r=\"3\"/><circle cx=\"184\" cy=\"76\" r=\"3\"/><circle cx=\"208\" cy=\"76\" r=\"3\"/><circle cx=\"232\" cy=\"76\" r=\"3\"/><circle cx=\"256\" cy=\"76\" r=\"3\"/><circle cx=\"112\" cy=\"102\" r=\"3\"/><circle cx=\"160\" cy=\"102\" r=\"3\"/><circle cx=\"208\" cy=\"102\" r=\"3\"/><circle cx=\"232\" cy=\"102\" r=\"3\"/><circle cx=\"256\" cy=\"102\" r=\"3\"/><circle cx=\"112\" cy=\"128\" r=\"3\"/><circle cx=\"136\" cy=\"128\" r=\"3\"/><circle cx=\"184\" cy=\"128\" r=\"3\"/><circle cx=\"232\" cy=\"128\" r=\"3\"/><circle cx=\"256\" cy=\"128\" r=\"3\"/><circle cx=\"136\" cy=\"152\" r=\"3\"/><circle cx=\"160\" cy=\"152\" r=\"3\"/><circle cx=\"208\" cy=\"152\" r=\"3\"/><circle cx=\"256\" cy=\"152\" r=\"3\"/></g><g fill=\"#B58A2F\"><circle cx=\"136\" cy=\"102\" r=\"9\"/><circle cx=\"184\" cy=\"102\" r=\"9\"/><circle cx=\"160\" cy=\"128\" r=\"9\"/><circle cx=\"208\" cy=\"128\" r=\"9\"/><circle cx=\"112\" cy=\"152\" r=\"9\"/><circle cx=\"184\" cy=\"152\" r=\"9\"/><circle cx=\"232\" cy=\"152\" r=\"9\"/></g><g fill=\"#F3EEE2\"><circle cx=\"136\" cy=\"102\" r=\"3\"/><circle cx=\"184\" cy=\"102\" r=\"3\"/><circle cx=\"160\" cy=\"128\" r=\"3\"/><circle cx=\"208\" cy=\"128\" r=\"3\"/><circle cx=\"112\" cy=\"152\" r=\"3\"/><circle cx=\"184\" cy=\"152\" r=\"3\"/><circle cx=\"232\" cy=\"152\" r=\"3\"/></g><circle cx=\"184\" cy=\"102\" r=\"13\" fill=\"none\" stroke=\"#1A1200\" stroke-width=\"2\"/><path d=\"M18 196Q20 160 46 154Q72 160 74 196Z\" fill=\"#E8CF84\"/><ellipse cx=\"46\" cy=\"128\" rx=\"14\" ry=\"16\" fill=\"#1A1200\"/><circle cx=\"46\" cy=\"134\" r=\"11\" fill=\"#E7BE97\"/><path d=\"M36 130Q37 120 47 120Q57 120 56 130Q50 125 36 130Z\" fill=\"#1A1200\"/><circle cx=\"42\" cy=\"135\" r=\"1.3\" fill=\"#1A1200\"/><circle cx=\"50\" cy=\"135\" r=\"1.3\" fill=\"#1A1200\"/><path d=\"M41 140Q46 144 51 140\" stroke=\"#7A3B2A\" stroke-width=\"1.4\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M286 196Q288 156 312 150Q336 156 338 196Z\" fill=\"#4A5686\"/><path d=\"M292 162L262 124\" stroke=\"#4A5686\" stroke-width=\"10\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"260\" cy=\"120\" r=\"6\" fill=\"#B9825A\"/><circle cx=\"312\" cy=\"128\" r=\"12\" fill=\"#B9825A\"/><path d=\"M300 126Q300 112 312 112Q324 112 324 126Q318 120 300 126Z\" fill=\"#1A1200\"/><circle cx=\"308\" cy=\"129\" r=\"1.3\" fill=\"#1A1200\"/><circle cx=\"316\" cy=\"129\" r=\"1.3\" fill=\"#1A1200\"/><path d=\"M307 135Q312 139 317 135\" stroke=\"#1A1200\" stroke-width=\"1.4\" fill=\"none\" stroke-linecap=\"round\"/></svg>"};

  const VERSES = {
    en: [
      { ref: 'Ecclesiastes 4:10', text: 'For if they fall, the one will lift up his fellow.', art: 'ladder' },
      { ref: 'Matthew 18:20', text: 'For where two or three are gathered together in my name, there am I in the midst of them.', art: 'call' },
      { ref: 'Psalm 119:105', text: 'Thy word is a lamp unto my feet, and a light unto my path.', art: 'lamp' },
    ],
    am: [
      { ref: 'መክብብ 4፥10', text: 'ቢወድቁ አንዱ ሌላውን ያነሣዋልና።', art: 'ladder' },
      { ref: 'ማቴዎስ 18፥20', text: 'ሁለት ወይም ሦስት ሆነው በስሜ በሚሰበሰቡበት በዚያ በመካከላቸው እኔ እገኛለሁ።', art: 'call' },
      { ref: 'መዝሙር 119፥105', text: 'ቃልህ ለእግሬ መብራት፥ ለመንገዴም ብርሃን ነው።', art: 'lamp' },
    ],
  };

  const COMM = {
    en: {
      pillVerse: 'Verse of the day', pillComm: 'Community',
      members: ['Members', 'people growing in faith together'],
      live: ['Live now', 'sessions happening right now'],
      sessions: ['This week', 'live sessions held this week'],
      share: 'Share verse', dots: 'Go to slide',
    },
    am: {
      pillVerse: 'የዕለቱ ጥቅስ', pillComm: 'ማኅበረሰብ',
      members: ['አባላት', 'በእምነት አብረው የሚያድጉ'],
      live: ['አሁን በቀጥታ', 'አሁን እየተካሄዱ ያሉ ክፍለ-ጊዜዎች'],
      sessions: ['በዚህ ሳምንት', 'በዚህ ሳምንት የተካሄዱ ክፍለ-ጊዜዎች'],
      share: 'ጥቅስ አጋራ', dots: 'ወደ ስላይድ ሂድ',
    },
  };

  const ORDER = ['v0', 'members', 'v1', 'live', 'v2', 'sessions'];
  const INTERVAL = 5000;

  const state = { i: 0, timer: null, held: false, stats: {}, built: false, lang: null };
  const $ = id => document.getElementById(id);
  const lang = () => (typeof currentLanguage !== 'undefined' && currentLanguage === 'am') ? 'am' : 'en';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = n => (n == null ? '–' : Number(n).toLocaleString('en-US'));

  function slideHtml(key, L) {
    if (key[0] === 'v') {
      const v = VERSES[lang()][Number(key[1])];
      return '<div class="hc-slide" data-key="' + key + '" data-kind="verse">' +
        '<div class="hc-art">' + ART[v.art] + '</div>' +
        '<div class="hc-body"><div class="hc-verse">' + esc(v.text) + '</div>' +
        '<div class="hc-ref">' + esc(v.ref) + '</div></div></div>';
    }
    const [kicker, caption] = L[key];
    const val = key === 'members' ? state.stats.total_users : key === 'live' ? state.stats.live_now : state.stats.sessions_week;
    return '<div class="hc-slide" data-key="' + key + '" data-kind="stat">' +
      '<div class="hc-art">' + ART[key] + '</div>' +
      '<div class="hc-body"><div class="hc-kicker">' + esc(kicker) + '</div>' +
      '<div class="hc-num" data-stat="' + key + '">' + num(val) + '</div>' +
      '<div class="hc-cap">' + esc(caption) + '</div></div></div>';
  }

  function build() {
    const root = $('homeCarousel');
    if (!root) return;
    const L = COMM[lang()];
    state.lang = lang();
    root.classList.toggle('hc-am', state.lang === 'am');
    root.querySelector('.hc-stage').innerHTML = ORDER.map(k => slideHtml(k, L)).join('');
    root.querySelector('.hc-dots').innerHTML = ORDER.map((k, i) =>
      '<button type="button" class="hc-dot" data-i="' + i + '" aria-label="' + esc(L.dots + ' ' + (i + 1)) + '"></button>').join('');
    const share = root.querySelector('.hc-share');
    if (share) share.setAttribute('aria-label', L.share);
    state.built = true;
    show(state.i, true);
  }

  function show(i, instant) {
    const root = $('homeCarousel');
    if (!root || !state.built) return;
    state.i = (i + ORDER.length) % ORDER.length;
    const key = ORDER[state.i];
    const isVerse = key[0] === 'v';
    const L = COMM[lang()];
    root.querySelectorAll('.hc-slide').forEach(el => {
      const on = el.dataset.key === key;
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    root.querySelectorAll('.hc-dot').forEach((d, n) => {
      const on = n === state.i;
      d.classList.toggle('is-on', on);
      d.setAttribute('aria-current', on ? 'true' : 'false');
    });
    root.classList.toggle('is-verse', isVerse);
    const pill = root.querySelector('.hc-pill');
    if (pill) pill.textContent = isVerse ? L.pillVerse : L.pillComm;
    const btn = $('markReadBtn');
    if (btn) { btn.tabIndex = isVerse ? 0 : -1; btn.setAttribute('aria-hidden', isVerse ? 'false' : 'true'); }
    if (instant) root.classList.add('hc-instant');
    else root.classList.remove('hc-instant');
  }

  function schedule() {
    clearInterval(state.timer);
    state.timer = null;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    state.timer = setInterval(() => {
      if (state.held || document.hidden) return;
      const page = $('page-dashboard');
      if (page && !page.classList.contains('active')) return;
      show(state.i + 1);
    }, INTERVAL);
  }

  function hold(v) { state.held = v; }

  function wire() {
    const root = $('homeCarousel');
    if (!root || root.dataset.wired) return;
    root.dataset.wired = '1';
    root.addEventListener('click', e => {
      const d = e.target.closest('.hc-dot');
      if (d) { show(Number(d.dataset.i)); schedule(); }
    });
    root.addEventListener('mouseenter', () => hold(true));
    root.addEventListener('mouseleave', () => hold(false));
    // Swipe: a short sideways drag moves one slide and restarts the timer.
    let sx = 0, sy = 0, st = 0, tracking = false;
    root.addEventListener('touchstart', e => {
      const t0 = e.touches[0];
      sx = t0.clientX; sy = t0.clientY; st = Date.now(); tracking = true; hold(true);
    }, { passive: true });
    root.addEventListener('touchend', e => {
      hold(false);
      if (!tracking) return;
      tracking = false;
      const t1 = e.changedTouches[0];
      const dx = t1.clientX - sx, dy = t1.clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - st < 800) {
        show(state.i + (dx < 0 ? 1 : -1));
        schedule();
      }
    }, { passive: true });
    root.addEventListener('touchcancel', () => { tracking = false; hold(false); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
  }

  // Text the share button should send: whichever verse is on screen, or the next one.
  function currentVerse() {
    const key = ORDER[state.i];
    const idx = key[0] === 'v' ? Number(key[1]) : 0;
    return VERSES[lang()][idx];
  }

  function setStats(s) {
    state.stats = s || {};
    document.querySelectorAll('#homeCarousel [data-stat]').forEach(el => {
      const k = el.dataset.stat;
      const v = k === 'members' ? state.stats.total_users : k === 'live' ? state.stats.live_now : state.stats.sessions_week;
      el.textContent = num(v);
    });
  }

  function render() {
    wire();
    if (!state.built || state.lang !== lang()) build();
    schedule();
  }

  window.HomeCarousel = { render, setStats, currentVerse, show };
})();

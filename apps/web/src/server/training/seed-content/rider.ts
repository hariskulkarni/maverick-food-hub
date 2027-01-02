/**
 * Flavrly starter training library: delivery riders.
 *
 * Seed data only. Lesson bodies use the supported markdown subset (headings,
 * paragraphs, bullets, numbered lists, bold, italic, links). App-specific
 * lessons (cash, using the app, unreachable customers) describe only what the
 * rider app actually does: button labels and screen names are taken from
 * apps/rider-native.
 */
import type { SeedModule } from '../types';

export const RIDER_MODULES: SeedModule[] = [
  // ───────────────────────────────────────────────────────────────────────────
  // 1. Road safety & helmet
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-road-safety-helmet',
    legacyAliases: ['Staying safe on the road', 'Road safety basics'],
    title: 'Road safety and your helmet',
    summary:
      'Helmet, visibility, speed, phone use, lane discipline, fatigue and daily vehicle checks. The basics that get you home safe after every shift.',
    category: 'SAFETY',
    audience: 'RIDER',
    isRequired: true,
    blocksShift: true,
    durationMin: 15,
    order: 10,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 7,
    translations: {
      hi: {
        title: 'सड़क सुरक्षा और आपका हेलमेट',
        summary:
          'हेलमेट, दिखाई देना, स्पीड, फ़ोन का इस्तेमाल, लेन अनुशासन, थकान और रोज़ की गाड़ी जांच। हर शिफ़्ट के बाद सुरक्षित घर पहुंचने की बुनियादी बातें।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'Your helmet, every ride',
        body: `## No helmet, no ride

Your head is the one thing a new phone or a new bike cannot replace. Wear your helmet on every ride, even a two-minute trip to the restaurant next door. Traffic law requires a helmet on a two-wheeler, and Flavrly expects it on every order.

### What a good helmet looks like

- It carries the **ISI mark**. This shows it meets the Indian safety standard.
- It fits snugly. It should not wobble when you shake your head.
- The **chin strap is fastened** every time. An open strap means the helmet can fly off in a fall.
- The visor is clean and not badly scratched, so you can see clearly, day and night.
- A full-face helmet protects your jaw and face as well as your head.

### Replace it when

- It has taken a hard hit or a fall, even if it looks fine from outside.
- The inner padding is broken or the strap buckle does not lock.
- The shell has cracks.

*A helmet hanging from your mirror protects nobody.* Strap it on before you start the engine.`,
        translations: {
          hi: {
            title: 'हर राइड पर हेलमेट',
            body: `## हेलमेट नहीं, तो राइड नहीं

नया फ़ोन या नई बाइक मिल सकती है, लेकिन आपका सिर नहीं। हर राइड पर हेलमेट पहनें, चाहे बगल वाले रेस्टोरेंट तक दो मिनट का ही रास्ता हो। ट्रैफ़िक कानून के अनुसार दोपहिया पर हेलमेट ज़रूरी है, और Flavrly हर ऑर्डर पर यही उम्मीद करता है।

### अच्छा हेलमेट कैसा होता है

- उस पर **ISI मार्क** होना चाहिए। इसका मतलब है कि वह भारतीय सुरक्षा मानक पर खरा है।
- वह सिर पर कसकर बैठे। सिर हिलाने पर हिलना नहीं चाहिए।
- **चिन स्ट्रैप हर बार बंद हो।** खुला स्ट्रैप हो तो गिरने पर हेलमेट उछलकर निकल सकता है।
- वाइज़र साफ़ हो और उस पर ज़्यादा खरोंच न हों, ताकि दिन और रात में साफ़ दिखे।
- फ़ुल-फ़ेस हेलमेट सिर के साथ-साथ जबड़े और चेहरे को भी बचाता है।

### हेलमेट कब बदलें

- अगर उसे ज़ोर की चोट लगी हो या वह गिरा हो, भले ही बाहर से ठीक दिखे।
- अंदर की गद्दी टूट गई हो या स्ट्रैप का बकल लॉक न हो।
- शेल में दरार हो।

*शीशे पर लटका हेलमेट किसी को नहीं बचाता।* इंजन चालू करने से पहले हेलमेट पहनकर स्ट्रैप बंद करें।`,
          },
        },
      },
      {
        kind: 'CHECKLIST',
        title: 'Before you go online: vehicle and gear check',
        body: 'Take two minutes before every shift. Small problems found in the parking lot do not become big problems on the road.',
        checklistItems: [
          'Tyres have enough air and no cuts or bulges',
          'Front and rear brakes work and do not feel spongy',
          'Headlight, tail light, brake light and both indicators work',
          'Horn works',
          'Both mirrors are fitted and adjusted so you can see behind you',
          'Chain is not loose or dry (for bikes with a chain)',
          'Enough fuel or battery charge for your shift',
          'Driving licence, registration, insurance and pollution papers are valid and with you',
          'ISI-marked helmet with a working chin strap',
          'Phone charged and mounted securely on the handlebar',
        ],
        translations: {
          hi: {
            title: 'ऑनलाइन होने से पहले: गाड़ी और सामान की जांच',
            body: 'हर शिफ़्ट से पहले दो मिनट निकालें। पार्किंग में पकड़ी गई छोटी दिक्कत सड़क पर बड़ी मुसीबत नहीं बनती।',
            checklistItems: [
              'टायरों में पूरी हवा है और कोई कट या उभार नहीं है',
              'आगे और पीछे के ब्रेक ठीक काम कर रहे हैं, ढीले नहीं लगते',
              'हेडलाइट, टेल लाइट, ब्रेक लाइट और दोनों इंडिकेटर चल रहे हैं',
              'हॉर्न काम कर रहा है',
              'दोनों शीशे लगे हैं और ऐसे सेट हैं कि पीछे दिखे',
              'चेन ढीली या सूखी नहीं है (चेन वाली बाइक के लिए)',
              'शिफ़्ट के लिए पूरा पेट्रोल या बैटरी चार्ज है',
              'ड्राइविंग लाइसेंस, RC, इंश्योरेंस और प्रदूषण के कागज़ वैध हैं और साथ में हैं',
              'ISI मार्क वाला हेलमेट जिसका चिन स्ट्रैप ठीक है',
              'फ़ोन चार्ज है और हैंडल पर मज़बूती से लगा है',
            ],
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Speed, lanes and being seen',
        body: `## A late order is better than an accident

No delivery is worth a crash. Customers would rather wait five more minutes than have you hurt. Ride at a speed that lets you stop in time if someone steps out or a vehicle brakes in front of you.

### Speed

- Follow the speed limit and slow down further near schools, markets, hospitals and crowded lanes.
- Keep a safe gap from the vehicle in front. You need room to brake.
- Slow down before speed breakers, potholes and turns, not on them.

### Lane discipline

- Ride on the correct side of the road. **Never ride the wrong way**, even for a short distance to save a U-turn.
- Do not weave between vehicles or squeeze between buses and trucks.
- Do not ride on footpaths. They are for people walking.
- Stop at red lights and stop lines. Traffic law applies to delivery riders like everyone else.
- Use your indicator before every turn or lane change, and check your mirror.

### Being seen

- Keep your headlight on and clean.
- Wear bright or reflective clothing, especially in the evening and at night.
- Stay out of the blind spots of buses and trucks. If you cannot see the driver's mirror, the driver cannot see you.`,
        translations: {
          hi: {
            title: 'स्पीड, लेन और दिखाई देना',
            body: `## देर से पहुंचा ऑर्डर, एक्सीडेंट से बेहतर है

कोई भी डिलीवरी एक्सीडेंट के लायक नहीं है। ग्राहक पांच मिनट और इंतज़ार कर लेगा, लेकिन आपका चोटिल होना नहीं चाहेगा। इतनी स्पीड रखें कि कोई अचानक सामने आए या आगे की गाड़ी ब्रेक लगाए तो आप समय पर रुक सकें।

### स्पीड

- स्पीड लिमिट का पालन करें। स्कूल, बाज़ार, अस्पताल और भीड़ वाली गलियों में और धीमे चलें।
- आगे वाली गाड़ी से सुरक्षित दूरी रखें। ब्रेक लगाने के लिए जगह चाहिए।
- स्पीड ब्रेकर, गड्ढे और मोड़ से पहले धीमे हों, उन पर पहुंचकर नहीं।

### लेन अनुशासन

- सड़क की सही साइड पर चलें। **कभी भी उल्टी दिशा में न चलें**, चाहे U-टर्न बचाने के लिए थोड़ी दूर ही क्यों न हो।
- गाड़ियों के बीच से टेढ़ा-मेढ़ा न निकलें और बस या ट्रक के बीच न घुसें।
- फ़ुटपाथ पर गाड़ी न चलाएं। वह पैदल चलने वालों के लिए है।
- लाल बत्ती और स्टॉप लाइन पर रुकें। ट्रैफ़िक कानून डिलीवरी राइडर पर भी बाकी सबकी तरह लागू होता है।
- हर मोड़ या लेन बदलने से पहले इंडिकेटर दें और शीशे में देखें।

### दिखाई देना

- हेडलाइट चालू और साफ़ रखें।
- चमकीले या रिफ़्लेक्टिव कपड़े पहनें, ख़ासकर शाम और रात में।
- बस और ट्रक के ब्लाइंड स्पॉट से दूर रहें। अगर आपको ड्राइवर का शीशा नहीं दिख रहा, तो ड्राइवर भी आपको नहीं देख पा रहा।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Your phone: only when stopped or mounted',
        body: `## Eyes on the road

The Flavrly app sends you orders, maps and alerts, but none of it is worth taking your eyes off the road while moving.

### The rules

1. **Mount your phone** on the handlebar with a proper holder before you start. Never hold it in your hand while riding.
2. **Set up navigation before you move.** Open the route, check it, then start riding.
3. **Do not type, tap buttons or read messages while moving.** If a new order or message pops up, it can wait until you stop.
4. **Pull over safely** to the side of the road before you call a customer, reply to support or update an order step.
5. Do not hold the phone between your ear and helmet to talk while riding.

### Why it matters

A glance at your phone for two seconds means you travel several metres without looking. That is enough to miss a pothole, a pedestrian or a car stopping suddenly.

*Tip:* keep your phone charged with a power bank, so you are never tempted to fiddle with a low-battery phone on the move.`,
        translations: {
          hi: {
            title: 'फ़ोन: सिर्फ़ रुककर या होल्डर में',
            body: `## नज़र सड़क पर

Flavrly ऐप आपको ऑर्डर, मैप और अलर्ट भेजता है, लेकिन चलती गाड़ी पर इनमें से किसी के लिए सड़क से नज़र हटाना ठीक नहीं।

### नियम

1. **फ़ोन को हैंडल पर अच्छे होल्डर में लगाएं** और फिर चलें। चलाते समय फ़ोन कभी हाथ में न पकड़ें।
2. **चलने से पहले नेविगेशन सेट करें।** रास्ता खोलें, देखें, फिर निकलें।
3. **चलते हुए टाइप न करें, बटन न दबाएं और मैसेज न पढ़ें।** नया ऑर्डर या मैसेज आए तो रुकने तक इंतज़ार कर सकता है।
4. ग्राहक को कॉल करने, सपोर्ट को जवाब देने या ऑर्डर का स्टेप अपडेट करने से पहले **सुरक्षित जगह पर साइड में रुकें**।
5. चलाते समय फ़ोन को कान और हेलमेट के बीच फंसाकर बात न करें।

### यह क्यों ज़रूरी है

दो सेकंड फ़ोन देखने का मतलब है कई मीटर बिना देखे चलना। इतने में गड्ढा, पैदल आदमी या अचानक रुकती कार छूट सकती है।

*सुझाव:* पावर बैंक से फ़ोन चार्ज रखें, ताकि कम बैटरी वाले फ़ोन से चलते-चलते छेड़छाड़ करने की ज़रूरत न पड़े।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Fatigue: know when to stop',
        body: `## A tired rider is a slow-reacting rider

Long hours, heat and traffic wear you down. When you are tired, you react late, misjudge gaps and miss things you would normally see.

### Warning signs

- Your eyes feel heavy or you keep blinking and yawning.
- You cannot remember the last few minutes of the road.
- You drift in your lane or miss a turn.
- You feel irritated or rushed for no clear reason.

### What to do

- **Take a real break.** Stop, get off the bike, drink water and eat something.
- On the Home screen of the app, tap **Take a break** and choose 15, 30 or 60 minutes. No new orders come during the break. Orders you already have stay with you, so finish them or stop somewhere safe first. Tap **End break now** to come back early.
- If you are too tired to ride safely, go offline for the day. Your safety comes first.
- Get enough sleep before an early or long shift.
- Do not ride after drinking alcohol or taking anything that makes you drowsy. Traffic law forbids riding under the influence, and it puts you and others in danger.

![A break in the app: the time left and the button End break now](https://flavrly.in/tutorials/rider-a-break.webp)`,
        translations: {
          hi: {
            title: 'थकान: कब रुकना है, यह पहचानें',
            body: `## थका हुआ राइडर देर से रिएक्ट करता है

लंबे घंटे, गर्मी और ट्रैफ़िक आपको थका देते हैं। थकान में आप देर से रिएक्ट करते हैं, दूरी का अंदाज़ा गलत लगाते हैं और वो चीज़ें छूट जाती हैं जो आम तौर पर दिख जातीं।

### चेतावनी के संकेत

- आंखें भारी लगें या बार-बार पलकें झपकें और उबासी आए।
- पिछले कुछ मिनट का रास्ता याद न आए।
- गाड़ी लेन में इधर-उधर हो या मोड़ छूट जाए।
- बिना वजह चिड़चिड़ापन या जल्दबाज़ी महसूस हो।

### क्या करें

- **सच में ब्रेक लें।** रुकें, गाड़ी से उतरें, पानी पिएं और कुछ खाएं।
- ऐप की Home स्क्रीन पर **Take a break** दबाएं और 15, 30 या 60 मिनट चुनें। ब्रेक में नए ऑर्डर नहीं आते। जो ऑर्डर पहले से हैं वे आपके पास रहते हैं, इसलिए पहले उन्हें पूरा करें या सुरक्षित जगह रुकें। जल्दी वापस आने के लिए **End break now** दबाएं।
- अगर इतने थके हैं कि सुरक्षित नहीं चला सकते, तो उस दिन ऑफ़लाइन हो जाएं। आपकी सुरक्षा सबसे पहले है।
- सुबह जल्दी या लंबी शिफ़्ट से पहले पूरी नींद लें।
- शराब पीकर या नींद लाने वाली कोई चीज़ लेकर गाड़ी न चलाएं। ट्रैफ़िक कानून नशे में गाड़ी चलाने से मना करता है, और इससे आप और दूसरे ख़तरे में पड़ते हैं।

![ऐप में ब्रेक: बचा हुआ समय और End break now बटन](https://flavrly.in/tutorials/rider-a-break.webp)`,
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'Which helmet should you wear on a Flavrly delivery?',
        options: [
          'Any cap or light helmet, as long as it is on your head',
          'An ISI-marked helmet with the chin strap fastened',
          'An ISI-marked helmet, strap open so it is quick to remove',
          'No helmet is needed for short trips inside the colony',
        ],
        correctIndex: 1,
        explanation:
          'Only an ISI-marked helmet with the chin strap fastened protects you properly. An open strap lets the helmet come off in a fall.',
        translations: {
          hi: {
            prompt: 'Flavrly डिलीवरी पर कौन-सा हेलमेट पहनना चाहिए?',
            options: [
              'कोई भी टोपी या हल्का हेलमेट, बस सिर पर हो',
              'ISI मार्क वाला हेलमेट, चिन स्ट्रैप बंद करके',
              'ISI मार्क वाला हेलमेट, स्ट्रैप खुला ताकि जल्दी उतर जाए',
              'कॉलोनी के अंदर छोटे रास्ते पर हेलमेट की ज़रूरत नहीं',
            ],
            explanation:
              'सिर्फ़ ISI मार्क वाला हेलमेट, जिसका चिन स्ट्रैप बंद हो, ठीक से बचाता है। खुला स्ट्रैप हो तो गिरने पर हेलमेट निकल सकता है।',
          },
        },
      },
      {
        prompt: 'A new order alert pops up while you are riding. What should you do?',
        options: [
          'Read it quickly at the next speed breaker',
          'Tap to view it with one hand while riding slowly',
          'Ask a pillion or passer-by to read it for you',
          'Keep riding and check it only after you have pulled over safely',
        ],
        correctIndex: 3,
        explanation:
          'Never read or tap your phone while moving. Pull over safely first; the alert can wait a few seconds.',
        translations: {
          hi: {
            prompt: 'राइड करते समय नए ऑर्डर का अलर्ट आता है। आपको क्या करना चाहिए?',
            options: [
              'अगले स्पीड ब्रेकर पर जल्दी से पढ़ लें',
              'धीरे चलाते हुए एक हाथ से टैप करके देख लें',
              'किसी और से पढ़वा लें',
              'चलते रहें और सुरक्षित जगह रुकने के बाद ही देखें',
            ],
            explanation:
              'चलते हुए फ़ोन न पढ़ें, न टैप करें। पहले सुरक्षित जगह रुकें; अलर्ट कुछ सेकंड इंतज़ार कर सकता है।',
          },
        },
      },
      {
        prompt: 'The restaurant is across the road, but the U-turn is 300 metres away. What is the right choice?',
        options: [
          'Take the U-turn and ride on the correct side',
          'Ride the wrong way slowly for the short distance',
          'Ride on the footpath to cross over',
          'Cut across the divider gap with your horn on',
        ],
        correctIndex: 0,
        explanation:
          'Riding the wrong way, even briefly, is against traffic law and a common cause of head-on crashes. Take the proper U-turn.',
        translations: {
          hi: {
            prompt: 'रेस्टोरेंट सड़क के ठीक उस पार है, लेकिन U-टर्न 300 मीटर दूर है। सही रास्ता क्या है?',
            options: [
              'U-टर्न लें और सही साइड पर चलें',
              'थोड़ी दूरी के लिए धीरे-धीरे उल्टी दिशा में चलें',
              'फ़ुटपाथ पर चलकर पार करें',
              'हॉर्न बजाते हुए डिवाइडर के गैप से काट लें',
            ],
            explanation:
              'उल्टी दिशा में चलना, थोड़ी देर के लिए भी, ट्रैफ़िक कानून के ख़िलाफ़ है और आमने-सामने की टक्कर की बड़ी वजह है। सही U-टर्न लें।',
          },
        },
      },
      {
        prompt: 'You keep yawning and missed a turn twice. What is the safest action?',
        options: [
          'Ride faster to finish the shift sooner',
          'Turn up music in your earphones to stay alert',
          'Stop, take a break with water and food, or go offline if you are still too tired',
          'Accept one more order and then rest',
        ],
        correctIndex: 2,
        explanation:
          'These are fatigue warning signs. Stop and rest; use Take a break in the app, or go offline if you cannot ride safely.',
        translations: {
          hi: {
            prompt: 'आपको बार-बार उबासी आ रही है और दो बार मोड़ छूट गया। सबसे सुरक्षित कदम क्या है?',
            options: [
              'शिफ़्ट जल्दी ख़त्म करने के लिए तेज़ चलाएं',
              'जागते रहने के लिए ईयरफ़ोन में गाना तेज़ करें',
              'रुकें, पानी और खाने के साथ ब्रेक लें, या फिर भी थके हों तो ऑफ़लाइन हो जाएं',
              'एक और ऑर्डर ले लें, फिर आराम करें',
            ],
            explanation:
              'ये थकान के संकेत हैं। रुककर आराम करें; ऐप में Take a break का इस्तेमाल करें, या सुरक्षित नहीं चला सकते तो ऑफ़लाइन हो जाएं।',
          },
        },
      },
      {
        prompt: 'During your pre-shift check, your brake light does not come on. What should you do?',
        options: [
          'Ignore it; brake lights only matter at night',
          'Get it fixed before riding, because drivers behind you need to know when you stop',
          'Ride anyway and use hand signals all day',
          'Go online and fix it after the dinner rush',
        ],
        correctIndex: 1,
        explanation:
          'A working brake light warns the vehicle behind you that you are slowing down. Fix lighting faults before you go online.',
        translations: {
          hi: {
            prompt: 'शिफ़्ट से पहले जांच में आपकी ब्रेक लाइट नहीं जल रही। क्या करना चाहिए?',
            options: [
              'नज़रअंदाज़ करें; ब्रेक लाइट सिर्फ़ रात में ज़रूरी है',
              'चलाने से पहले ठीक करवाएं, क्योंकि पीछे वाले को पता चलना चाहिए कि आप रुक रहे हैं',
              'फिर भी चलाएं और दिनभर हाथ से इशारा करें',
              'ऑनलाइन हो जाएं और डिनर की भीड़ के बाद ठीक करवाएं',
            ],
            explanation:
              'चालू ब्रेक लाइट पीछे वाली गाड़ी को बताती है कि आप धीमे हो रहे हैं। ऑनलाइन होने से पहले लाइट की ख़राबी ठीक करवाएं।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Food hygiene in transit
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-food-hygiene-transit',
    title: 'Food hygiene in transit',
    summary:
      'Keep every order safe from the restaurant counter to the customer: a clean insulated bag, sealed packages, hot and cold kept apart, clean hands, and what to do about illness or spills.',
    category: 'SAFETY',
    audience: 'RIDER',
    isRequired: true,
    durationMin: 12,
    order: 20,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 7,
    translations: {
      hi: {
        title: 'रास्ते में खाने की साफ़-सफ़ाई',
        summary:
          'रेस्टोरेंट काउंटर से ग्राहक तक हर ऑर्डर सुरक्षित रखें: साफ़ इंसुलेटेड बैग, सील बंद पैकेट, गर्म और ठंडा अलग, साफ़ हाथ, और बीमारी या खाना गिरने पर क्या करें।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'You are part of the food safety chain',
        body: `## Food safety does not stop at the kitchen

The restaurant cooks the food safely. Your job is to keep it that way until it reaches the customer. FSSAI food safety guidance covers the whole journey of food, including how it is carried. On Flavrly, that part of the journey is you.

### The three things that matter most

- **Clean:** a clean bag, clean hands, nothing dirty touching the food.
- **Sealed:** the package leaves the restaurant sealed and reaches the customer sealed.
- **On time and at the right temperature:** hot food stays hot, cold food stays cold, and nothing sits around longer than needed.

When customers open a Flavrly order, they are trusting that nobody has touched their food on the way. Every rider keeps that trust, or breaks it for everyone.`,
        translations: {
          hi: {
            title: 'आप खाद्य सुरक्षा की कड़ी का हिस्सा हैं',
            body: `## खाद्य सुरक्षा किचन पर ख़त्म नहीं होती

रेस्टोरेंट खाना सुरक्षित तरीके से बनाता है। आपका काम है कि ग्राहक तक पहुंचने तक वह वैसा ही रहे। FSSAI की खाद्य सुरक्षा गाइडलाइन खाने के पूरे सफ़र पर लागू होती है, उसे ले जाने के तरीके पर भी। Flavrly पर सफ़र का वह हिस्सा आप हैं।

### तीन सबसे ज़रूरी बातें

- **साफ़:** साफ़ बैग, साफ़ हाथ, कोई गंदी चीज़ खाने को न छुए।
- **सील बंद:** पैकेट रेस्टोरेंट से सील होकर निकले और ग्राहक तक सील ही पहुंचे।
- **समय पर और सही तापमान पर:** गर्म खाना गर्म रहे, ठंडा खाना ठंडा, और कुछ भी ज़रूरत से ज़्यादा देर पड़ा न रहे।

जब ग्राहक Flavrly का ऑर्डर खोलता है, तो उसे भरोसा होता है कि रास्ते में किसी ने उसका खाना नहीं छुआ। हर राइडर या तो यह भरोसा बनाए रखता है, या सबके लिए तोड़ देता है।`,
          },
        },
      },
      {
        kind: 'CHECKLIST',
        title: 'Your delivery bag: daily care',
        body: 'Your insulated bag is a food container. Treat it like one. Run through this list at the start of every shift.',
        checklistItems: [
          'Wipe the inside and outside of the bag with a clean cloth and food-safe cleaner',
          'Check there are no crumbs, spills or bad smells left from yesterday',
          'Let the bag dry fully before you put food in it',
          'Keep personal things out of the food bag: no helmet, shoes, raincoat, tools or fuel',
          'Check the zip or flap closes fully so heat and dust stay out',
          'Carry a separate liner or divider to keep hot and cold items apart',
          'Keep the bag closed between pickup and handover',
        ],
        translations: {
          hi: {
            title: 'डिलीवरी बैग की रोज़ की देखभाल',
            body: 'आपका इंसुलेटेड बैग खाने का डिब्बा है। उसके साथ वैसा ही बर्ताव करें। हर शिफ़्ट की शुरुआत में यह लिस्ट देखें।',
            checklistItems: [
              'बैग को अंदर और बाहर साफ़ कपड़े और खाने के लिए सुरक्षित क्लीनर से पोंछें',
              'देखें कि कल का कोई टुकड़ा, गिरा खाना या बदबू न बची हो',
              'खाना रखने से पहले बैग पूरी तरह सूखने दें',
              'खाने के बैग में निजी सामान न रखें: हेलमेट, जूते, रेनकोट, औज़ार या पेट्रोल नहीं',
              'देखें कि ज़िप या ढक्कन पूरा बंद होता है ताकि गर्मी और धूल बाहर रहे',
              'गर्म और ठंडी चीज़ें अलग रखने के लिए अलग लाइनर या डिवाइडर रखें',
              'पिकअप से हैंडओवर तक बैग बंद रखें',
            ],
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Sealed packages and hot and cold',
        body: `## Never open a sealed package

Restaurants seal orders so the customer knows nobody has touched the food. **Never open, peel back or re-tape a seal**, for any reason. Do not taste, smell or check inside.

- If a seal is broken or missing at pickup, tell the restaurant staff before you leave and ask them to reseal or repack it.
- If a package gets damaged on the way, do not try to fix it yourself. See the next lesson for what to do.

### Keep hot and cold apart

- Put hot items on one side of the bag and cold items (drinks, desserts, ice cream) on the other, with a divider in between.
- Keep containers upright. Curries, soups and drinks spill if they lie flat.
- Put heavy items at the bottom and light or fragile items on top.
- Do not stack the bag so tightly that boxes get crushed.

### Do not keep food waiting

- Go straight from pickup to the customer. Do not run personal errands with food in the bag.
- Do not leave the bag open in the sun or rain while you wait.`,
        translations: {
          hi: {
            title: 'सील बंद पैकेट, गर्म और ठंडा',
            body: `## सील बंद पैकेट कभी न खोलें

रेस्टोरेंट ऑर्डर सील करते हैं ताकि ग्राहक को पता रहे कि किसी ने खाना नहीं छुआ। **किसी भी वजह से सील न खोलें, न उखाड़ें, न दोबारा टेप लगाएं।** न चखें, न सूंघें, न अंदर झांकें।

- अगर पिकअप के समय सील टूटी है या नहीं है, तो निकलने से पहले रेस्टोरेंट स्टाफ़ को बताएं और दोबारा सील या पैक करने को कहें।
- अगर रास्ते में पैकेट ख़राब हो जाए, तो ख़ुद ठीक करने की कोशिश न करें। क्या करना है, अगले पाठ में देखें।

### गर्म और ठंडा अलग रखें

- गर्म चीज़ें बैग की एक तरफ़ और ठंडी चीज़ें (ड्रिंक, मिठाई, आइसक्रीम) दूसरी तरफ़ रखें, बीच में डिवाइडर लगाएं।
- डिब्बे सीधे रखें। करी, सूप और ड्रिंक लेटाने पर गिर जाते हैं।
- भारी चीज़ें नीचे और हल्की या नाज़ुक चीज़ें ऊपर रखें।
- बैग इतना ठूंसकर न भरें कि डिब्बे दब जाएं।

### खाने को इंतज़ार न कराएं

- पिकअप से सीधे ग्राहक के पास जाएं। बैग में खाना रखकर निजी काम न निपटाएं।
- इंतज़ार करते समय बैग धूप या बारिश में खुला न छोड़ें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Clean hands, illness and spills',
        body: `## Clean hands

- Wash your hands with soap, or use hand sanitiser, before your shift, after using the toilet, after eating and after handling cash.
- Keep your nails short and clean.
- Cover any cut or wound on your hands with a clean bandage.
- Do not touch your face, nose or mouth while handling orders.

## Feeling unwell? Do not ride

If you have fever, vomiting, loose motions, a bad cough or any infection that could pass to others, **do not take orders**. Go offline and rest.

- Let Flavrly know by raising a ticket in **Help & Support** in the app. Pick the category that fits best and describe what is happening.
- Come back online only when you feel well again.

## If food spills or a package is damaged

1. Do not open, repack or wipe the inside of the package yourself.
2. If you are still at the restaurant, show the staff and ask them to fix or remake it.
3. If it happens on the road, pull over safely and message **Platform Support** from the **Messages** screen, or raise an **Order issue** ticket in Help & Support. Follow their instructions.
4. Be honest with the customer. Never hand over a damaged or leaking order as if nothing happened.
5. Clean and dry your bag before the next order.`,
        translations: {
          hi: {
            title: 'साफ़ हाथ, बीमारी और गिरा खाना',
            body: `## साफ़ हाथ

- शिफ़्ट से पहले, टॉयलेट के बाद, खाने के बाद और कैश संभालने के बाद हाथ साबुन से धोएं या सैनिटाइज़र लगाएं।
- नाख़ून छोटे और साफ़ रखें।
- हाथ पर कोई कट या घाव हो तो साफ़ पट्टी से ढकें।
- ऑर्डर संभालते समय चेहरा, नाक या मुंह न छुएं।

## तबीयत ठीक नहीं? गाड़ी न चलाएं

अगर बुख़ार, उल्टी, दस्त, तेज़ खांसी या कोई ऐसा संक्रमण है जो दूसरों को लग सकता है, तो **ऑर्डर न लें**। ऑफ़लाइन होकर आराम करें।

- ऐप में **Help & Support** में टिकट बनाकर Flavrly को बताएं। सबसे सही कैटेगरी चुनें और बताएं क्या हो रहा है।
- तबीयत ठीक होने पर ही दोबारा ऑनलाइन आएं।

## अगर खाना गिर जाए या पैकेट ख़राब हो

1. पैकेट को ख़ुद न खोलें, न दोबारा पैक करें, न अंदर से पोंछें।
2. अगर अभी रेस्टोरेंट पर हैं, तो स्टाफ़ को दिखाएं और ठीक करने या दोबारा बनाने को कहें।
3. अगर रास्ते में हुआ, तो सुरक्षित जगह रुकें और **Messages** स्क्रीन से **Platform Support** को मैसेज करें, या Help & Support में **Order issue** टिकट बनाएं। उनके निर्देश मानें।
4. ग्राहक से सच बोलें। ख़राब या रिसता हुआ ऑर्डर ऐसे न दें जैसे कुछ हुआ ही नहीं।
5. अगले ऑर्डर से पहले बैग साफ़ करके सुखा लें।`,
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'At pickup, you notice the seal on a biryani box is torn. What should you do?',
        options: [
          'Press the seal back down and deliver it',
          'Tell the restaurant staff before leaving and ask them to reseal or repack it',
          'Open it to check the food is fine, then tape it shut',
          'Deliver it and let the customer decide',
        ],
        correctIndex: 1,
        explanation:
          'Never fix or open a seal yourself. Ask the restaurant to reseal or repack before you leave.',
        translations: {
          hi: {
            prompt: 'पिकअप पर आप देखते हैं कि बिरयानी के डिब्बे की सील फटी है। क्या करें?',
            options: [
              'सील को दबाकर वापस चिपका दें और डिलीवर कर दें',
              'निकलने से पहले रेस्टोरेंट स्टाफ़ को बताएं और दोबारा सील या पैक करने को कहें',
              'खोलकर देख लें कि खाना ठीक है, फिर टेप लगा दें',
              'डिलीवर कर दें और ग्राहक को तय करने दें',
            ],
            explanation:
              'सील को ख़ुद कभी ठीक न करें, न खोलें। निकलने से पहले रेस्टोरेंट से दोबारा सील या पैक करवाएं।',
          },
        },
      },
      {
        prompt: 'An order has hot dal and a cold kulfi. How should you pack them in your bag?',
        options: [
          'Kulfi on top of the dal so it stays steady',
          'Both together in one corner to save space',
          'Kulfi in your jacket pocket',
          'On opposite sides of the bag with a divider, both upright',
        ],
        correctIndex: 3,
        explanation:
          'Keep hot and cold items apart with a divider, and keep containers upright so nothing spills.',
        translations: {
          hi: {
            prompt: 'एक ऑर्डर में गर्म दाल और ठंडी कुल्फ़ी है। बैग में कैसे रखें?',
            options: [
              'कुल्फ़ी को दाल के ऊपर रखें ताकि टिकी रहे',
              'जगह बचाने के लिए दोनों एक कोने में साथ रखें',
              'कुल्फ़ी जैकेट की जेब में रखें',
              'बैग की उल्टी तरफ़ों में, बीच में डिवाइडर के साथ, दोनों सीधे',
            ],
            explanation:
              'गर्म और ठंडी चीज़ें डिवाइडर से अलग रखें, और डिब्बे सीधे रखें ताकि कुछ न गिरे।',
          },
        },
      },
      {
        prompt: 'You woke up with fever and loose motions. What is the right step?',
        options: [
          'Stay offline, rest, and let Flavrly know through Help & Support',
          'Ride anyway but wear a mask',
          'Take only short-distance orders today',
          'Ride and wash your hands more often',
        ],
        correctIndex: 0,
        explanation:
          'Illness can pass to customers through food. Do not take orders until you are well, and tell Flavrly through Help & Support.',
        translations: {
          hi: {
            prompt: 'सुबह उठे तो बुख़ार और दस्त है। सही कदम क्या है?',
            options: [
              'ऑफ़लाइन रहें, आराम करें, और Help & Support से Flavrly को बताएं',
              'फिर भी चलाएं लेकिन मास्क पहन लें',
              'आज सिर्फ़ पास के ऑर्डर लें',
              'चलाएं और ज़्यादा बार हाथ धोएं',
            ],
            explanation:
              'बीमारी खाने के ज़रिए ग्राहकों तक पहुंच सकती है। ठीक होने तक ऑर्डर न लें, और Help & Support से Flavrly को बताएं।',
          },
        },
      },
      {
        prompt: 'Which item can you keep inside your insulated food bag?',
        options: [
          'Your wet raincoat',
          'A spare can of fuel',
          'A clean divider to separate hot and cold orders',
          'Your shoes, in a plastic cover',
        ],
        correctIndex: 2,
        explanation:
          'The food bag is for food only. A clean divider helps keep orders safe; personal items, wet gear and fuel never go inside.',
        translations: {
          hi: {
            prompt: 'इंसुलेटेड खाने के बैग के अंदर क्या रख सकते हैं?',
            options: [
              'आपका गीला रेनकोट',
              'पेट्रोल का अतिरिक्त डिब्बा',
              'गर्म और ठंडे ऑर्डर अलग करने वाला साफ़ डिवाइडर',
              'प्लास्टिक कवर में आपके जूते',
            ],
            explanation:
              'खाने का बैग सिर्फ़ खाने के लिए है। साफ़ डिवाइडर ऑर्डर को सुरक्षित रखता है; निजी सामान, गीला सामान और पेट्रोल कभी अंदर न रखें।',
          },
        },
      },
      {
        prompt: 'A drink leaks inside the bag while you are on the road. What should you do?',
        options: [
          'Wipe the cup and deliver without saying anything',
          'Pull over safely and contact Platform Support or raise an Order issue ticket, then follow their instructions',
          'Throw the order away and go offline',
          'Buy a similar drink from a shop and swap it',
        ],
        correctIndex: 1,
        explanation:
          'Do not hide or fix damage yourself. Contact Flavrly support from the app, follow their instructions and be honest with the customer.',
        translations: {
          hi: {
            prompt: 'रास्ते में बैग के अंदर ड्रिंक गिर जाती है। क्या करें?',
            options: [
              'कप पोंछकर बिना कुछ बताए डिलीवर कर दें',
              'सुरक्षित जगह रुकें, Platform Support से संपर्क करें या Order issue टिकट बनाएं, फिर उनके निर्देश मानें',
              'ऑर्डर फेंक दें और ऑफ़लाइन हो जाएं',
              'दुकान से वैसी ही ड्रिंक ख़रीदकर बदल दें',
            ],
            explanation:
              'नुकसान को छिपाएं नहीं, न ख़ुद ठीक करें। ऐप से Flavrly सपोर्ट से संपर्क करें, उनके निर्देश मानें और ग्राहक से सच बोलें।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Customer handover etiquette
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-handover-etiquette',
    legacyAliases: ['Five-star customer service', '5-star customer service', 'Customer service basics'],
    title: 'Customer handover etiquette',
    summary:
      'How to hand over an order politely and safely: finding the door, greeting the customer, contactless handover, the delivery code, privacy and staying calm when things go wrong.',
    category: 'CUSTOMER_SERVICE',
    audience: 'RIDER',
    isRequired: true,
    durationMin: 10,
    order: 30,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 7,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Arriving at the address',
        body: `## Read before you ring

When you reach the customer, the delivery screen shows everything the customer told Flavrly. Read it before you call or ring the bell.

- **DROP**: the address, plus *Floor / flat* and *Landmark* when the customer added them.
- **Note**: directions for the address, such as "ring the second bell" or "leave with security".
- **CUSTOMER NOTE**: anything the customer wrote about the order itself.

If you cannot find the place, pull over and tap **Call customer**, then **Call now**. Flavrly rings your phone first. Pick up, and it connects you to the customer.

### At the gate

- Park safely and legally. Do not block gates, driveways or ambulances.
- Be polite with security guards and follow the society's rules for delivery riders.
- Take your helmet off or lift the visor when you speak to people, so they can see and hear you.
- Carry the bag to the door; do not swing it around. The food inside should arrive the way it left the restaurant.`,
      },
      {
        kind: 'TEXT',
        title: 'The handover',
        body: `## Small things make a big difference

A calm, polite handover is often the only part of Flavrly a customer sees in person.

1. Greet the customer: "Hello, your Flavrly order."
2. Confirm it is the right person or flat before you hand anything over.
3. Hand the package over upright, the way it was packed.
4. Ask for the **delivery code** and enter it in the app (more on this below).
5. Tap **Confirm delivery**, thank the customer and leave.

On a cash order, collect the money before you confirm.

### Do

- Stay polite even if the customer is in a hurry or unhappy.
- Keep your voice low late at night.
- Wear clean clothes and keep your bag clean.

### Do not

- Do not ask for ratings, tips or reviews.
- Do not enter the customer's home. Hand over at the door.
- Do not comment on the customer, their home or their food.
- Do not open the package to "show" the customer the food.`,
      },
      {
        kind: 'TEXT',
        title: 'Delivery code and contactless handover',
        body: `## The delivery code protects you

Every Flavrly order has a delivery code. The customer reads it to you, you type it in the app and tap **Confirm delivery**. This proves the order reached the right person.

![The handover part of the delivery screen: photo (1) and delivery code (2)](https://flavrly.in/tutorials/rider-a-hand-over.webp)

- The customer finds the code on their order page. **Never guess it.**
- Never confirm before the customer has the food.
- If the code is wrong, the app shows how many tries are left. Politely ask the customer to read it again. After five wrong codes the order locks, and only Flavrly support can help.
- You can also tap **Add proof-of-delivery photo** to take a photo of the order at the door. It is optional.

## Contactless handover

Some customers prefer not to meet face to face. If the customer asks for contactless delivery:

1. Tap **Call customer**, or speak through the door, and ask for the delivery code.
2. Place the package on a clean, dry surface at the door, never directly on the ground or in a puddle.
3. Step back a little and wait until the customer collects it, or until they confirm they have it.
4. Take a proof-of-delivery photo if you like.
5. Type the code and tap **Confirm delivery**.

Only leave an order at a door or with security when the customer or Flavrly support has clearly told you to.`,
      },
      {
        kind: 'TEXT',
        title: 'Privacy and difficult moments',
        body: `## Respect the customer's privacy

The app shows you the customer's name and address so you can complete the order. Calls go through Flavrly, so neither side sees the other's number. This information is for this delivery only.

- Do not ask for the customer's number, and do not contact them after the delivery.
- Do not share their address, name or order details with anyone.
- Do not take photos of the customer or the inside of their home.

## When things go wrong

Sometimes a customer is upset about a late order, a missing item or something else.

- Stay calm and polite. Do not argue or raise your voice.
- Explain what you know honestly. Do not make promises about refunds or replacements.
- For order problems, message **Platform Support** from **Messages** or raise an **Order issue** ticket in **Help & Support**.
- If you feel unsafe, leave. In danger, call 112 first, then use SOS in the **Safety Centre**.
- If a customer is abusive or a serious dispute happens, file it afterwards under **Report an Incident** and choose *Customer dispute* or *Harassment*.`,
      },
    ],
    questions: [
      {
        prompt: 'Where in the app do you find the floor, landmark and the customer\'s special instructions?',
        options: [
          'In the Earnings tab',
          'In the DROP section of the active delivery screen',
          'Only by calling the restaurant',
          'In the Refer & Earn screen',
        ],
        correctIndex: 1,
        explanation:
          'The DROP section shows the address, Floor / flat, Landmark and the customer Note. Read it before you call or ring.',
      },
      {
        prompt: 'The customer cannot find their delivery code. What should you do?',
        options: [
          'Guess a likely code and try it',
          'Hand over the food and confirm later',
          'Wait while they find it, and never confirm without the correct code',
          'Leave the order at the door and go',
        ],
        correctIndex: 2,
        explanation:
          'The delivery code proves the order reached the right person. Never guess it: after five wrong codes the order locks.',
      },
      {
        prompt: 'A customer asks for a contactless handover. Which is correct?',
        options: [
          'Get the code by phone or through the door and place the order on a clean, dry surface at the door',
          'Put the bag on the ground and leave immediately without the code',
          'Insist on handing it over by hand',
          'Enter the home and leave it on the dining table',
        ],
        correctIndex: 0,
        explanation:
          'For contactless delivery, collect the code without contact and place the package on a clean, dry surface. Never skip the code.',
      },
      {
        prompt: 'After delivery, may you message the customer to ask for a good rating?',
        options: [
          'Yes, politely, once',
          'Yes, if the order was late',
          'Only on festival days',
          'No. Do not ask for ratings or contact customers after the delivery',
        ],
        correctIndex: 3,
        explanation:
          'Customer details are for the delivery only. Asking for ratings or contacting customers afterwards is not allowed.',
      },
      {
        prompt: 'A customer starts shouting at you about a missing item. What should you do first?',
        options: [
          'Argue back so they know it is not your fault',
          'Stay calm, be polite, and contact Flavrly support from the app about the missing item',
          'Promise a full refund',
          'Take the order back to the restaurant without telling anyone',
        ],
        correctIndex: 1,
        explanation:
          'Stay calm and do not promise refunds. Raise the order problem with Flavrly support; if you feel unsafe, leave. In danger, call 112 first.',
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Cash and payments
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-cash-and-payments',
    legacyAliases: ['Handling cash-on-delivery orders', 'Handling COD orders', 'COD basics'],
    title: 'Cash on delivery and payments',
    summary:
      'How cash-on-delivery orders work in the Flavrly app: collecting cash or a digital payment at the door, tracking your cash in hand, depositing it, and how it affects your withdrawals.',
    category: 'EARNINGS',
    audience: 'RIDER',
    isRequired: true,
    durationMin: 12,
    order: 40,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 7,
    translations: {
      hi: {
        title: 'कैश ऑन डिलीवरी और पेमेंट',
        summary:
          'Flavrly ऐप में कैश ऑन डिलीवरी ऑर्डर कैसे चलते हैं: दरवाज़े पर कैश या डिजिटल पेमेंट लेना, अपने पास का कैश देखना, उसे जमा करना, और पैसे निकालने पर इसका असर।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'Cash on delivery: the basics',
        body: `## What a COD order means

On a cash-on-delivery (COD) order, the customer has not paid yet. They pay when you hand over the food. The cash you collect is not your earnings. You must hand it in.

### Know the amount

The top of the delivery screen shows the order code, the number of items and the **order total in ₹**, rounded to a whole rupee. That total is what the customer pays. From app version 1.1.1 it also says **Cash: collect at the door** or **Paid online**. The green amount on the right is *your earning* for the trip, not the amount to collect.

When you reach the customer, the card **Customer wants to pay digitally?** shows the exact amount. The card does not appear on an order that is already paid. On that order, do not ask for money.

### At the door

1. Tell the customer the order total clearly.
2. Count the cash in front of the customer and give the correct change.
3. Hand over the food and ask for the delivery code.
4. Type the code and tap **Confirm delivery**. The app now counts the full amount as cash in your hand.

- Collect the cash before you confirm the delivery.
- Keep the cash in a safe, separate place, not loose in the food bag.
- Do not accept payment into your personal UPI or bank account. If the customer wants to pay digitally, use the app. The next lesson shows how.

### Never mix cash with your own money

Keep COD cash separate from your personal money. Do not spend it, lend it or use it for fuel. You hand it in, and the records must match.`,
        translations: {
          hi: {
            title: 'कैश ऑन डिलीवरी: बुनियादी बातें',
            body: `## COD ऑर्डर का मतलब

कैश ऑन डिलीवरी (COD) ऑर्डर में ग्राहक ने अभी पैसे नहीं दिए हैं। वह खाना मिलने पर पैसे देता है। जो कैश आप लेते हैं, वह आपकी कमाई नहीं है। उसे जमा करना ज़रूरी है।

### रकम जानें

डिलीवरी स्क्रीन के ऊपर ऑर्डर कोड, आइटम की संख्या और **ऑर्डर का कुल ₹** दिखता है, पूरे रुपये में। ग्राहक यही कुल रकम देता है। ऐप के वर्शन 1.1.1 से साथ में **Cash: collect at the door** (दरवाज़े पर कैश लें) या **Paid online** (पेमेंट हो चुका है) भी लिखा होता है। दाईं तरफ़ की हरी रकम इस ट्रिप की *आपकी कमाई* है, लेने वाली रकम नहीं।

ग्राहक के पास पहुंचने पर **Customer wants to pay digitally?** कार्ड सही-सही रकम दिखाता है। जिस ऑर्डर का पेमेंट पहले हो चुका है, उस पर यह कार्ड नहीं आता। ऐसे ऑर्डर पर पैसे न मांगें।

### दरवाज़े पर

1. ग्राहक को ऑर्डर की कुल रकम साफ़ बताएं।
2. कैश ग्राहक के सामने गिनें और सही छुट्टा लौटाएं।
3. खाना दें और डिलीवरी कोड मांगें।
4. कोड टाइप करें और **Confirm delivery** दबाएं। अब ऐप पूरी रकम को आपके हाथ का कैश गिनता है।

- डिलीवरी कन्फ़र्म करने से पहले कैश ले लें।
- कैश को सुरक्षित और अलग जगह रखें, खाने के बैग में खुला नहीं।
- अपने निजी UPI या बैंक खाते में पेमेंट न लें। ग्राहक डिजिटल पेमेंट करना चाहे तो ऐप का इस्तेमाल करें। अगला पाठ तरीका बताता है।

### कैश को अपने पैसों में न मिलाएं

COD का कैश अपने निजी पैसों से अलग रखें। उसे ख़र्च न करें, उधार न दें और पेट्रोल में न लगाएं। यह कैश जमा करना होता है, और हिसाब मिलना चाहिए।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Customer wants to pay by UPI or card',
        body: `## Collect digitally from the app

Some customers on COD orders prefer to pay by UPI or card at the door. The app lets you take that payment, if the restaurant accepts online payment.

After you tap **I've reached the customer** on a COD order, the card **Customer wants to pay digitally?** appears.

![The card with the exact amount and the button Collect via UPI / Card](https://flavrly.in/tutorials/rider-a-pay-digital.webp)

1. Tap **Collect via UPI / Card**.
2. The app asks **Collect digitally?** and shows the amount. Tap **Open payment page**.
3. A payment page opens on your phone. The customer pays by UPI or card on that page.
4. Go back to the app. It shows **Confirming payment…** while it checks the payment.
5. When the money has arrived, you see **Paid digitally** with the amount and *Don't collect any cash for this order.*
6. Ask for the delivery code and tap **Confirm delivery** as usual.

### Important

- The amount is always the order total. You cannot change it.
- **Do not take cash as well** once you see **Paid digitally**.
- Closing the payment page does not mean the money arrived. Only **Paid digitally** means it did.
- If the payment does not go through, the app tells you why and the button changes to **Try digital payment again**. Try again, or tap **Take cash instead**.
- If the app says online payment is not available for this restaurant, take cash.

### If you see Still not confirmed

The payment can still arrive later. Ask the customer to check their UPI or bank app first.

- **The money has left their account**: do not take cash. Tap **Try digital payment again**. If it is still not confirmed, message support and wait.
- **The money has not left**: tap **Take cash instead**. Take the cash when the app says that the customer can no longer pay online. Then confirm the delivery.
- **The app could not make sure that the page is closed**: take cash only if the money has not left. Ask the customer not to pay on that page any more.
- **No Take cash instead button**: the app checks when you tap **Confirm delivery**. Read the message before you tap it again. If the customer has already paid online, give the cash back.
- **They paid both ways**: raise a **Payment** ticket with the order code. The Flavrly team returns one payment. It does not happen by itself.

### Remember

- A digital payment does not count as cash in your hand.`,
        translations: {
          hi: {
            title: 'ग्राहक UPI या कार्ड से देना चाहता है',
            body: `## ऐप से डिजिटल पेमेंट लें

COD ऑर्डर पर कुछ ग्राहक दरवाज़े पर UPI या कार्ड से देना पसंद करते हैं। अगर रेस्टोरेंट ऑनलाइन पेमेंट लेता है, तो आप ऐप से यह पेमेंट ले सकते हैं।

COD ऑर्डर पर **I've reached the customer** दबाने के बाद **Customer wants to pay digitally?** कार्ड आता है।

![सही रकम वाला कार्ड और Collect via UPI / Card बटन](https://flavrly.in/tutorials/rider-a-pay-digital.webp)

1. **Collect via UPI / Card** दबाएं।
2. ऐप **Collect digitally?** पूछता है और रकम दिखाता है। **Open payment page** दबाएं।
3. आपके फ़ोन पर पेमेंट पेज खुलता है। ग्राहक उसी पेज पर UPI या कार्ड से पैसे देता है।
4. ऐप पर वापस आएं। पेमेंट की जांच होने तक **Confirming payment…** दिखता है।
5. पैसे आ जाने पर रकम के साथ **Paid digitally** और *Don't collect any cash for this order.* दिखता है।
6. डिलीवरी कोड मांगें और हमेशा की तरह **Confirm delivery** दबाएं।

### ज़रूरी बातें

- रकम हमेशा ऑर्डर की कुल रकम होती है। आप उसे बदल नहीं सकते।
- **Paid digitally** दिखने के बाद **कैश न लें**।
- पेमेंट पेज बंद होने का मतलब यह नहीं कि पैसे आ गए। सिर्फ़ **Paid digitally** का मतलब है कि पैसे आ गए।
- पेमेंट न हो तो ऐप कारण बताता है और बटन **Try digital payment again** बन जाता है। दोबारा कोशिश करें या **Take cash instead** दबाएं।
- अगर ऐप बताए कि इस रेस्टोरेंट के लिए ऑनलाइन पेमेंट उपलब्ध नहीं है, तो कैश लें।

### अगर Still not confirmed दिखे

पेमेंट बाद में भी आ सकता है। पहले ग्राहक से उनका UPI या बैंक ऐप देखने को कहें।

- **खाते से पैसे कट गए हैं**: कैश न लें। **Try digital payment again** दबाएं। फिर भी कन्फ़र्म न हो तो सपोर्ट को मैसेज करें और इंतज़ार करें।
- **पैसे नहीं कटे हैं**: **Take cash instead** दबाएं। जब ऐप बताए कि ग्राहक अब ऑनलाइन पेमेंट नहीं कर सकता, तब कैश लें। फिर डिलीवरी कन्फ़र्म करें।
- **ऐप पक्का न कर सके कि पेज बंद हो गया है**: कैश तभी लें जब पैसे न कटे हों। ग्राहक से कहें कि अब उस पेज पर पेमेंट न करें।
- **Take cash instead बटन न हो**: **Confirm delivery** दबाने पर ऐप जांच करता है। दोबारा दबाने से पहले मैसेज पढ़ें। अगर ग्राहक ऑनलाइन पेमेंट कर चुका है, तो कैश लौटा दें।
- **दोनों तरह से पैसे दे दिए**: ऑर्डर कोड के साथ **Payment** टिकट बनाएं। Flavrly टीम एक पेमेंट लौटाती है। यह अपने आप नहीं होता।

### याद रखें

- डिजिटल पेमेंट आपके हाथ के कैश में नहीं गिना जाता।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Cash in Hand and depositing',
        body: `## Track what you are holding

Open the **Earnings** tab and tap **Cash in Hand**. The top card, **CASH TO DEPOSIT**, shows the COD cash you have collected and not yet settled.

![Cash in Hand: the top card is the cash you must hand in](https://flavrly.in/tutorials/rider-a-cash-in-hand.webp)

### Hand in the cash

- **Fleet riders**: hand the cash to the Flavrly team. If you do not know where, ask in a **Payment** ticket.
- **Dedicated riders**: hand the cash to your own restaurant.

Give the order codes from the list with the cash. Only the Flavrly team can record it. Neither you nor the restaurant staff can do it. The order moves to **Settled** after Flavrly records it. Pull down on the screen to refresh.

### Your receipt

After Flavrly has recorded your cash, the order shows your receipt: the amount, the date and who took it. You also see it at flavrly.in/rider under **Earnings**. No receipt? Raise a **Payment** ticket. Cash you give to your own restaurant has no Flavrly receipt.

### There is a limit on cash

A fleet rider can hold only a limited amount of COD cash. The limit is ₹3,000 unless Flavrly has changed it. Cash orders you have taken but not delivered count too. Above the limit you cannot claim more cash orders until you hand some in. Prepaid orders are not affected.

### What the statuses mean

- **To collect**: the order is not delivered yet.
- **Collected**, **Partial** or **Deposit pending**: the cash still counts as with you. Hand it in soon.
- **Mismatch**: the recorded amount does not match. This needs attention.
- **Reconciled** or **Waived**: settled. Nothing more to do.

### If you see a Mismatch

Open **Help & Support**, tap **Raise a ticket**, choose **Payment** and give the order code.`,
        translations: {
          hi: {
            title: 'Cash in Hand और कैश जमा करना',
            body: `## आपके पास कितना कैश है

**Earnings** टैब खोलें और **Cash in Hand** दबाएं। सबसे ऊपर का कार्ड **CASH TO DEPOSIT** वह COD कैश दिखाता है जो आपने लिया है और जिसका हिसाब अभी नहीं हुआ है।

![Cash in Hand: ऊपर का कार्ड वह कैश है जो आपको जमा करना है](https://flavrly.in/tutorials/rider-a-cash-in-hand.webp)

### कैश जमा करें

- **फ़्लीट राइडर**: कैश Flavrly टीम को दें। कहां देना है, यह पता न हो तो **Payment** टिकट में पूछें।
- **डेडिकेटेड राइडर**: कैश अपने रेस्टोरेंट को दें।

कैश के साथ लिस्ट के ऑर्डर कोड भी दें। इसे सिर्फ़ Flavrly टीम दर्ज कर सकती है। न आप, न रेस्टोरेंट का स्टाफ़। Flavrly के दर्ज करने के बाद ऑर्डर **Settled** में चला जाता है। रीफ़्रेश करने के लिए स्क्रीन को नीचे खींचें।

### आपकी रसीद

Flavrly के कैश दर्ज करने के बाद ऑर्डर पर आपकी रसीद दिखती है: रकम, तारीख और कैश किसने लिया। यह flavrly.in/rider पर **Earnings** में भी दिखती है। रसीद न दिखे तो **Payment** टिकट बनाएं। अपने रेस्टोरेंट को दिए कैश की Flavrly रसीद नहीं होती।

### कैश की एक सीमा है

फ़्लीट राइडर एक सीमा तक ही COD कैश रख सकता है। सीमा ₹3,000 है, जब तक Flavrly ने उसे बदला न हो। जो कैश ऑर्डर आपने लिए हैं पर डिलीवर नहीं किए, वे भी गिने जाते हैं। सीमा से ऊपर होने पर, कुछ कैश जमा करने तक आप और कैश ऑर्डर नहीं ले सकते। पहले से पेमेंट किए गए ऑर्डर पर असर नहीं होता।

### स्टेटस का मतलब

- **To collect**: ऑर्डर अभी डिलीवर नहीं हुआ।
- **Collected**, **Partial** या **Deposit pending**: कैश अभी आपके पास गिना जाता है। जल्दी जमा करें।
- **Mismatch**: दर्ज रकम मेल नहीं खाती। इस पर ध्यान देना ज़रूरी है।
- **Reconciled** या **Waived**: हिसाब पूरा। अब कुछ नहीं करना।

### अगर Mismatch दिखे

**Help & Support** खोलकर **Raise a ticket** दबाएं। **Payment** चुनें और ऑर्डर कोड लिखें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Cash and your withdrawals',
        body: `## Your pay and the cash are separate

When you confirm a delivery, the app shows **Delivered!** and adds your pay for that trip. You can see it in the **Earnings** tab.

COD cash is not part of your earnings. But while you still hold it, the same amount is held back from what you can withdraw.

### What you can withdraw

Open **Earnings** and tap **Payouts**. **AVAILABLE TO WITHDRAW** is:

- your total earnings,
- less withdrawals already paid or still being processed,
- less the COD cash you still carry.

For example, you have earned ₹2,000, you have made no withdrawals and you carry ₹500 in cash. You can withdraw ₹1,500. After the team settles the ₹500, you can withdraw the full ₹2,000.

### Good to know

- A withdrawal is a request. The Flavrly team makes the transfer within 3 working days.
- If the balance looks too low, check **Cash in Hand** first.
- If something still looks wrong, raise a **Payment** ticket in **Help & Support**.`,
        translations: {
          hi: {
            title: 'कैश और पैसे निकालना',
            body: `## आपकी कमाई और कैश अलग हैं

डिलीवरी कन्फ़र्म करने पर ऐप **Delivered!** दिखाता है और उस ट्रिप की कमाई जोड़ता है। आप इसे **Earnings** टैब में देख सकते हैं।

COD कैश आपकी कमाई का हिस्सा नहीं है। लेकिन जब तक वह आपके पास है, उतनी ही रकम निकालने वाले बैलेंस से रोक ली जाती है।

### आप कितना निकाल सकते हैं

**Earnings** खोलें और **Payouts** दबाएं। **AVAILABLE TO WITHDRAW** इस तरह बनता है:

- आपकी कुल कमाई,
- उसमें से वे निकासी घटाकर जो हो चुकी हैं या चल रही हैं,
- और वह COD कैश घटाकर जो अभी आपके पास है।

उदाहरण: आपने ₹2,000 कमाए हैं, अब तक कोई पैसा नहीं निकाला और आपके पास ₹500 कैश है। आप ₹1,500 निकाल सकते हैं। टीम के ₹500 का हिसाब पूरा करने के बाद आप पूरे ₹2,000 निकाल सकते हैं।

### जानने लायक बातें

- पैसे निकालना एक रिक्वेस्ट है। Flavrly टीम 3 कामकाजी दिनों में ट्रांसफ़र करती है।
- बैलेंस कम लगे तो पहले **Cash in Hand** देखें।
- फिर भी कुछ गलत लगे तो **Help & Support** में **Payment** टिकट बनाएं।`,
          },
        },
      },
      {
        kind: 'CHECKLIST',
        title: 'End-of-shift cash checklist',
        body: 'Before you finish for the day, run through this list.',
        checklistItems: [
          'Open Cash in Hand and check the CASH TO DEPOSIT amount',
          'Count the COD cash you are carrying and make sure it matches',
          'Keep COD cash separate from your personal money',
          'Hand in the cash as soon as you can, with the order codes: to the Flavrly team, or to your restaurant if you are a dedicated rider',
          'Later, check that the orders have moved to Settled',
          'Check for any Mismatch status and raise a Payment ticket if you see one',
        ],
        translations: {
          hi: {
            title: 'शिफ़्ट के अंत की कैश चेकलिस्ट',
            body: 'दिन का काम ख़त्म करने से पहले यह लिस्ट देखें।',
            checklistItems: [
              'Cash in Hand खोलें और CASH TO DEPOSIT की रकम देखें',
              'अपने पास का COD कैश गिनें और देखें कि रकम मेल खाती है',
              'COD कैश को अपने निजी पैसों से अलग रखें',
              'जितनी जल्दी हो सके, ऑर्डर कोड के साथ कैश जमा करें: Flavrly टीम को, या डेडिकेटेड राइडर हों तो अपने रेस्टोरेंट को',
              'बाद में देखें कि वे ऑर्डर Settled में चले गए हैं',
              'देखें कि कहीं Mismatch तो नहीं है, और हो तो Payment टिकट बनाएं',
            ],
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'On the active delivery screen, which amount does a COD customer pay?',
        options: [
          'The green amount on the right',
          'Whatever the customer has in cash',
          'The order total shown under the order code',
          'The order total plus your earning',
        ],
        correctIndex: 2,
        explanation:
          'The customer pays the order total shown under the order code. The green amount on the right is your earning for the trip.',
        translations: {
          hi: {
            prompt: 'डिलीवरी स्क्रीन पर COD ग्राहक कौन-सी रकम देता है?',
            options: [
              'दाईं तरफ़ की हरी रकम',
              'ग्राहक के पास जितना कैश हो',
              'ऑर्डर कोड के नीचे दिखने वाली ऑर्डर की कुल रकम',
              'ऑर्डर की कुल रकम और आपकी कमाई',
            ],
            explanation:
              'ग्राहक ऑर्डर कोड के नीचे दिखने वाली कुल रकम देता है। दाईं तरफ़ की हरी रकम इस ट्रिप की आपकी कमाई है।',
          },
        },
      },
      {
        prompt: 'A COD customer wants to pay by UPI. What is the right way?',
        options: [
          'Use Collect via UPI / Card in the app and let them pay on the payment page',
          'Give them your personal UPI ID',
          'Ask them to pay the restaurant directly',
          'Refuse and insist on cash',
        ],
        correctIndex: 0,
        explanation:
          'The app lets you collect digitally through Collect via UPI / Card. Never take payment into a personal account.',
        translations: {
          hi: {
            prompt: 'COD ग्राहक UPI से पैसे देना चाहता है। सही तरीका क्या है?',
            options: [
              'ऐप में Collect via UPI / Card दबाएं और ग्राहक को पेमेंट पेज पर पैसे देने दें',
              'उसे अपना निजी UPI ID दें',
              'उससे कहें कि सीधे रेस्टोरेंट को पैसे दे',
              'मना करें और कैश पर ज़ोर दें',
            ],
            explanation:
              'ऐप में Collect via UPI / Card से डिजिटल पेमेंट लिया जाता है। निजी खाते में पेमेंट कभी न लें।',
          },
        },
      },
      {
        prompt: 'The customer closed the payment page, but the app still shows Confirming payment… What does that mean?',
        options: [
          'The payment definitely went through, so hand over the food',
          'You should collect cash as well, to be safe',
          'The payment failed, so cancel the order',
          'The app is still checking; only Paid digitally means the money arrived',
        ],
        correctIndex: 3,
        explanation:
          'Closing the page is not proof of payment. Wait for Paid digitally. If the payment does not go through, try again or tap Take cash instead.',
        translations: {
          hi: {
            prompt: 'ग्राहक ने पेमेंट पेज बंद कर दिया, लेकिन ऐप में अभी भी Confirming payment… दिख रहा है। इसका क्या मतलब है?',
            options: [
              'पेमेंट पक्का हो गया, इसलिए खाना दे दें',
              'सुरक्षित रहने के लिए कैश भी ले लें',
              'पेमेंट फ़ेल हो गया, इसलिए ऑर्डर कैंसल करें',
              'ऐप अभी जांच रहा है; सिर्फ़ Paid digitally का मतलब है कि पैसे आ गए',
            ],
            explanation:
              'पेज बंद होना पेमेंट का सबूत नहीं है। Paid digitally का इंतज़ार करें। पेमेंट न हो तो दोबारा कोशिश करें या Take cash instead दबाएं।',
          },
        },
      },
      {
        prompt: 'You have earned ₹2,000 and made no withdrawals. You still carry ₹500 of COD cash. How much can you withdraw?',
        options: [
          '₹2,500',
          '₹1,500',
          '₹2,000',
          'Nothing until the end of the month',
        ],
        correctIndex: 1,
        explanation:
          'COD cash you still carry is held back from your balance. After it is handed in and settled, the ₹500 becomes available again.',
        translations: {
          hi: {
            prompt: 'आपने ₹2,000 कमाए हैं और कोई पैसा नहीं निकाला है। आपके पास अभी ₹500 COD कैश है। आप कितना निकाल सकते हैं?',
            options: [
              '₹2,500',
              '₹1,500',
              '₹2,000',
              'महीने के अंत तक कुछ नहीं',
            ],
            explanation:
              'जो COD कैश अभी आपके पास है, उतनी रकम बैलेंस से रोक ली जाती है। जमा होकर हिसाब पूरा होने पर ₹500 फिर से मिल जाते हैं।',
          },
        },
      },
      {
        prompt: 'One of your COD orders shows Mismatch in Cash in Hand. What should you do?',
        options: [
          'Ignore it; it will clear itself',
          'Pay the difference to the next customer',
          'Raise a Payment ticket with the order code',
          'Withdraw your earnings quickly before it is noticed',
        ],
        correctIndex: 2,
        explanation:
          'A Mismatch needs attention. Raise a Payment ticket in Help & Support with the order code.',
        translations: {
          hi: {
            prompt: 'Cash in Hand में आपके एक COD ऑर्डर पर Mismatch दिख रहा है। क्या करें?',
            options: [
              'नज़रअंदाज़ करें; अपने आप ठीक हो जाएगा',
              'अंतर की रकम अगले ग्राहक को दे दें',
              'ऑर्डर कोड के साथ Payment टिकट बनाएं',
              'किसी के देखने से पहले जल्दी अपनी कमाई निकाल लें',
            ],
            explanation:
              'Mismatch पर ध्यान देना ज़रूरी है। Help & Support में ऑर्डर कोड के साथ Payment टिकट बनाएं।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Using the rider app
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-using-the-app',
    legacyAliases: [
      'Completing a delivery, step-by-step',
      'Completing a delivery, step by step',
      'Completing a delivery',
    ],
    title: 'Using the Flavrly rider app',
    summary:
      'A step-by-step guide to the Flavrly rider app: going online, getting orders, navigating, pickup, confirming delivery, SOS and safety tools, reporting incidents and getting help.',
    category: 'APP_GUIDE',
    audience: 'RIDER',
    isRequired: true,
    durationMin: 18,
    order: 50,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 7,
    translations: {
      hi: {
        title: 'Flavrly राइडर ऐप का इस्तेमाल',
        summary:
          'Flavrly राइडर ऐप की कदम-दर-कदम गाइड: ऑनलाइन होना, ऑर्डर पाना, रास्ता देखना, पिकअप, डिलीवरी कन्फ़र्म करना, SOS और सुरक्षा टूल, घटना की रिपोर्ट और मदद पाना।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'Going online',
        body: `## The Home tab

The app has five tabs at the bottom: **Home**, **Orders**, **Activity**, **Earnings** and **Profile**.

On **Home**, use the switch to change your status:

- **You're online**: you receive delivery requests.
- **You're offline**: you do not get new orders.

If the app cannot put you online, it tells you why. A common reason is a document that is missing or expired.

### Before you switch on

- Allow **location**. The first time you go online, the app shows **Location while you're online**. Tap **Continue** and choose **Allow all the time**.
- Allow **notifications**, so you hear new orders.
- Keep your phone charged and your internet on.

Flavrly uses your location while you are online or on a delivery. It stops when you go offline or sign out. If you open a delivery you have not finished, sharing starts again until that delivery ends. While it runs, a notification says **You're online** or **Delivery in progress**. The app also sends your phone status, such as battery and location settings, so we can help you when the signal stops. A low battery or a setting alone never lowers your pay or rating. Read more at flavrly.in/rider under **What we share**.

### If you see You were set offline

Flavrly had no contact with your phone for over 2 minutes. Check your internet and the location setting. Then go online again.

### Need a short pause?

Tap **Take a break** on Home and pick 15, 30 or 60 minutes. During a break you get no new orders and the **Orders** list is empty. Orders you already have stay with you. New orders start again when the time is up, or when you tap **End break now**.`,
        translations: {
          hi: {
            title: 'ऑनलाइन होना',
            body: `## Home टैब

ऐप में नीचे पांच टैब हैं: **Home**, **Orders**, **Activity**, **Earnings** और **Profile**।

**Home** पर स्विच से अपना स्टेटस बदलें:

- **You're online**: आपको डिलीवरी रिक्वेस्ट मिलती हैं।
- **You're offline**: आपको नए ऑर्डर नहीं मिलते।

अगर ऐप आपको ऑनलाइन नहीं कर पाता, तो वह कारण बताता है। एक आम कारण है कोई कागज़ जो अपलोड नहीं है या जिसकी तारीख़ निकल गई है।

### चालू करने से पहले

- **लोकेशन** की अनुमति दें। पहली बार ऑनलाइन होने पर ऐप **Location while you're online** दिखाता है। **Continue** दबाएं और **Allow all the time** चुनें।
- **नोटिफ़िकेशन** की अनुमति दें, ताकि नए ऑर्डर की आवाज़ सुनाई दे।
- फ़ोन चार्ज रखें और इंटरनेट चालू रखें।

Flavrly आपकी लोकेशन तब इस्तेमाल करता है जब आप ऑनलाइन हों या डिलीवरी पर हों। ऑफ़लाइन होने या साइन आउट करने पर यह बंद हो जाता है। इस दौरान **You're online** या **Delivery in progress** का नोटिफ़िकेशन दिखता है। ऐप आपके फ़ोन की स्थिति भी भेजता है, जैसे बैटरी और लोकेशन की सेटिंग, ताकि सिग्नल रुकने पर हम आपकी मदद कर सकें। सिर्फ़ कम बैटरी या किसी सेटिंग की वजह से आपकी कमाई या रेटिंग कभी कम नहीं होती। ज़्यादा जानकारी flavrly.in/rider पर **What we share** में है।

### अगर You were set offline दिखे

Flavrly का आपके फ़ोन से 2 मिनट से ज़्यादा संपर्क नहीं हुआ। अपना इंटरनेट और लोकेशन की सेटिंग देखें। फिर दोबारा ऑनलाइन हों।

### थोड़ी देर रुकना है?

Home पर **Take a break** दबाएं और 15, 30 या 60 मिनट चुनें। ब्रेक में नए ऑर्डर नहीं आते और **Orders** की लिस्ट ख़ाली रहती है। जो ऑर्डर आपके पास पहले से हैं, वे आपके पास रहते हैं। समय पूरा होने पर या **End break now** दबाने पर नए ऑर्डर फिर शुरू हो जाते हैं।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Getting orders',
        body: `## Three ways orders reach you

### 1. The New order ready pop-up

When a new order is ready while you are online, a pop-up appears with a sound: **New order ready**. It shows the restaurant, the drop area, **YOU EARN** and how far the **PICKUP** is.

![The pop-up shows what you earn, the distance to the pickup, DISMISS and VIEW ORDER](https://flavrly.in/tutorials/rider-a-new-order.webp)

- Tap **VIEW ORDER** to open the Orders tab. The order is not yours until you claim it there.
- Tap **DISMISS** to close the pop-up. It also closes by itself after about 20 seconds.

### 2. The Orders tab

The **Orders** tab lists **Available orders**. Each card shows the restaurant, what you earn, the items, the distance and the drop area. You see the full address only after you claim.

- Tap **Claim this order** to take it. You must be online.
- **Order claimed** means it is now your active delivery. Tap **View on Home** to start.
- **Just missed it** means another rider was faster. Pick the next order.
- **Could not claim** gives the reason, such as a break, the delivery limit or too much COD cash. An older version of the app shows **Just missed it** for these too, so check your current deliveries and **Cash in Hand**.

### 3. Assigned orders and batch offers

- Sometimes an order is given to you directly. It shows on Home as **New request**. Open it and tap **Accept this delivery**. If you wait too long, it can go to another rider.
- While you are on a delivery, you may get a **Quick batch offer**. Tap **Accept** or **Decline** within 15 seconds. If you do not answer, the offer is declined.

*Safety first:* do not tap offers while riding. Pull over if you want to respond.`,
        translations: {
          hi: {
            title: 'ऑर्डर पाना',
            body: `## ऑर्डर तीन तरीकों से मिलते हैं

### 1. New order ready पॉप-अप

जब आप ऑनलाइन हों और नया ऑर्डर तैयार हो, तो आवाज़ के साथ पॉप-अप आता है: **New order ready**। इसमें रेस्टोरेंट, डिलीवरी का इलाका, **YOU EARN** और **PICKUP** की दूरी दिखती है।

![पॉप-अप में आपकी कमाई, पिकअप की दूरी, DISMISS और VIEW ORDER दिखते हैं](https://flavrly.in/tutorials/rider-a-new-order.webp)

- Orders टैब खोलने के लिए **VIEW ORDER** दबाएं। वहां क्लेम करने तक ऑर्डर आपका नहीं है।
- पॉप-अप बंद करने के लिए **DISMISS** दबाएं। यह करीब 20 सेकंड में अपने आप भी बंद हो जाता है।

### 2. Orders टैब

**Orders** टैब में **Available orders** की लिस्ट है। हर कार्ड पर रेस्टोरेंट, आपकी कमाई, आइटम, दूरी और डिलीवरी का इलाका दिखता है। पूरा पता क्लेम करने के बाद ही दिखता है।

- ऑर्डर लेने के लिए **Claim this order** दबाएं। आपका ऑनलाइन होना ज़रूरी है।
- **Order claimed** का मतलब है कि यह अब आपकी चालू डिलीवरी है। शुरू करने के लिए **View on Home** दबाएं।
- **Just missed it** का मतलब है कि कोई दूसरा राइडर पहले ले गया। अगला ऑर्डर चुनें।
- **Could not claim** में कारण लिखा होता है, जैसे ब्रेक, डिलीवरी की सीमा या ज़्यादा COD कैश। ऐप के पुराने वर्ज़न में इन पर भी **Just missed it** दिखता है, इसलिए अपनी चालू डिलीवरी और **Cash in Hand** देखें।

### 3. सीधे दिए गए ऑर्डर और बैच ऑफ़र

- कभी-कभी ऑर्डर सीधे आपको दिया जाता है। वह Home पर **New request** के रूप में दिखता है। उसे खोलें और **Accept this delivery** दबाएं। ज़्यादा देर करने पर वह दूसरे राइडर को जा सकता है।
- डिलीवरी के दौरान आपको **Quick batch offer** मिल सकता है। 15 सेकंड के अंदर **Accept** या **Decline** दबाएं। जवाब न देने पर ऑफ़र अपने आप मना हो जाता है।

*पहले सुरक्षा:* चलते हुए ऑफ़र पर टैप न करें। जवाब देना हो तो साइड में रुकें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Pickup and navigation',
        body: `## The delivery screen

Tap your current delivery on **Home** to open it. The screen shows four steps. The big button at the bottom always shows the next action.

![The four steps: Reach restaurant, Pick up order, Reach customer, Hand over](https://flavrly.in/tutorials/rider-a-steps.webp)

### Getting to the restaurant

1. Tap **Navigate to pickup in Google Maps** for directions. Do this *before* you start riding.
2. When you arrive, tap **I've reached the restaurant**.

The screen may say **Being prepared**. The food is not ready yet, but you can already ride to the restaurant.

### At the restaurant

1. Show the order code to the staff. It is at the top of the delivery screen.
2. Check the number of items, and check that every package is sealed.
3. Pack the bag well: hot and cold apart, containers upright.
4. Tap **I've picked up the order** only when you have the food.

If the app says the restaurant has not marked the order ready yet, ask the staff to mark it ready. Then tap again.

If you cannot do the pickup, tap **Can't do this pickup**. The order goes back to other riders.

### Your location during a delivery

The customer can follow the order on a map. This keeps working while you use Google Maps or lock your phone, if you chose **Allow all the time** or **Always**.

If you see **Tracking pauses in the background**, tap the button under it and allow location all the time.`,
        translations: {
          hi: {
            title: 'पिकअप और रास्ता',
            body: `## डिलीवरी स्क्रीन

**Home** पर अपनी चालू डिलीवरी पर टैप करके उसे खोलें। स्क्रीन पर चार स्टेप दिखते हैं। नीचे का बड़ा बटन हमेशा अगला काम बताता है।

![चार स्टेप: Reach restaurant, Pick up order, Reach customer, Hand over](https://flavrly.in/tutorials/rider-a-steps.webp)

### रेस्टोरेंट तक जाना

1. रास्ते के लिए **Navigate to pickup in Google Maps** दबाएं। यह *चलने से पहले* करें।
2. पहुंचने पर **I've reached the restaurant** दबाएं।

स्क्रीन पर **Being prepared** दिख सकता है। खाना अभी तैयार नहीं है, लेकिन आप रेस्टोरेंट के लिए निकल सकते हैं।

### रेस्टोरेंट पर

1. स्टाफ़ को ऑर्डर कोड दिखाएं। वह डिलीवरी स्क्रीन के ऊपर होता है।
2. आइटम की संख्या जांचें और देखें कि हर पैकेट सील बंद है।
3. बैग ठीक से लगाएं: गर्म और ठंडा अलग, डिब्बे सीधे।
4. खाना मिल जाने पर ही **I've picked up the order** दबाएं।

अगर ऐप कहे कि रेस्टोरेंट ने ऑर्डर को अभी तैयार नहीं दिखाया है, तो स्टाफ़ से उसे तैयार दिखाने को कहें। फिर दोबारा दबाएं।

अगर आप पिकअप नहीं कर सकते, तो **Can't do this pickup** दबाएं। ऑर्डर दूसरे राइडरों को वापस चला जाता है।

### डिलीवरी के दौरान आपकी लोकेशन

ग्राहक मैप पर ऑर्डर को देख सकता है। अगर आपने **Allow all the time** या **Always** चुना है, तो यह Google Maps चलाते समय या फ़ोन लॉक होने पर भी चलता रहता है।

अगर **Tracking pauses in the background** दिखे, तो उसके नीचे का बटन दबाएं और लोकेशन की अनुमति हमेशा के लिए दें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Delivering and confirming the handover',
        body: `## Getting to the customer

1. Tap **Navigate to customer in Google Maps** for directions.
2. Read the **DROP** details: address, *Floor / flat*, *Landmark* and any *Note*. Check the **CUSTOMER NOTE** too.
3. To speak to the customer, pull over and tap **Call customer**, then **Call now**. Flavrly rings your phone first. Pick up, and you are connected. Neither side sees the other's number.
4. When you arrive, tap **I've reached the customer**.

## Confirming delivery

At the customer, the screen shows **Confirm hand-over**.

1. If you like, tap **Add proof-of-delivery photo** and take a photo. It is optional.
2. On a cash order, collect the money first. See the module *Cash on delivery and payments*.
3. Hand over the order and ask the customer for their **delivery code**.
4. Type the code and tap **Confirm delivery**.
5. You see **Delivered!** and your earnings are added. Tap **Back to home**.

### If the code is wrong

The app shows how many tries are left. Ask the customer to read the code again. After five wrong codes the order locks, and only Flavrly support can help. Never guess a code.

### If the connection is weak

If the app cannot reach Flavrly, tap **Confirm delivery** again. You are not paid twice for the same order.`,
        translations: {
          hi: {
            title: 'डिलीवरी और हैंडओवर कन्फ़र्म करना',
            body: `## ग्राहक तक जाना

1. रास्ते के लिए **Navigate to customer in Google Maps** दबाएं।
2. **DROP** की जानकारी पढ़ें: पता, *Floor / flat*, *Landmark* और कोई *Note*। **CUSTOMER NOTE** भी देखें।
3. ग्राहक से बात करनी हो तो साइड में रुकें और **Call customer** दबाएं, फिर **Call now**। Flavrly पहले आपके फ़ोन पर घंटी करता है। फ़ोन उठाएं और आपकी बात जुड़ जाती है। दोनों में से किसी को दूसरे का नंबर नहीं दिखता।
4. पहुंचने पर **I've reached the customer** दबाएं।

## डिलीवरी कन्फ़र्म करना

ग्राहक के पास पहुंचने पर स्क्रीन पर **Confirm hand-over** दिखता है।

1. चाहें तो **Add proof-of-delivery photo** दबाकर फ़ोटो लें। यह ज़रूरी नहीं है।
2. कैश ऑर्डर पर पहले पैसे लें। *कैश ऑन डिलीवरी और पेमेंट* मॉड्यूल देखें।
3. ऑर्डर दें और ग्राहक से उसका **डिलीवरी कोड** मांगें।
4. कोड टाइप करें और **Confirm delivery** दबाएं।
5. **Delivered!** दिखता है और आपकी कमाई जुड़ जाती है। **Back to home** दबाएं।

### अगर कोड गलत हो

ऐप बताता है कि कितनी कोशिशें बची हैं। ग्राहक से कोड दोबारा पढ़ने को कहें। पांच गलत कोड के बाद ऑर्डर लॉक हो जाता है, और तब सिर्फ़ Flavrly सपोर्ट मदद कर सकता है। कोड का अंदाज़ा कभी न लगाएं।

### अगर नेटवर्क कमज़ोर हो

अगर ऐप Flavrly तक नहीं पहुंच पाता, तो **Confirm delivery** दोबारा दबाएं। एक ही ऑर्डर के पैसे दो बार नहीं जुड़ते।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'SOS and the Safety Centre',
        body: `## Your safety tools

Tap **Safety** on the Home screen, or open **Safety Centre** from **Profile**. From app version 1.1.1 there is also an **SOS** button on the delivery screen.

### In danger

**Call 112 first.** SOS in the app is extra help. It does not replace 112.

1. Tap **Call 112** at the top of the Safety Centre.
2. Then tap the big red **SOS** button and tap **Trigger SOS**. The app tries to alert the Flavrly team and to text your emergency contacts.
3. Read the **SOS ACTIVE** card. It says who was reached and who was not. If someone was not reached, call them yourself.
4. When you are safe, tap **Mark safe / resolve**, then **I'm safe**.

### Set up before you ride

Tap **Emergency Contacts** and add at least one person with a name and phone number. You can save up to five. The app tries to text them when you use SOS.

### Share my live trip

Tap **Share my live trip** to send family a link that shows where you are on a map. The link works for 4 hours. A new link stops the old one.`,
        translations: {
          hi: {
            title: 'SOS और Safety Centre',
            body: `## आपके सुरक्षा टूल

Home स्क्रीन पर **Safety** दबाएं, या **Profile** से **Safety Centre** खोलें। ऐप के वर्शन 1.1.1 से डिलीवरी स्क्रीन पर भी **SOS** बटन है।

### ख़तरे में

**पहले 112 पर कॉल करें।** ऐप का SOS अतिरिक्त मदद है। यह 112 की जगह नहीं लेता।

1. Safety Centre में ऊपर **Call 112** दबाएं।
2. फिर बड़ा लाल **SOS** बटन दबाएं और **Trigger SOS** दबाएं। ऐप Flavrly टीम को अलर्ट करने और आपके इमरजेंसी कॉन्टैक्ट को मैसेज भेजने की कोशिश करता है।
3. **SOS ACTIVE** कार्ड पढ़ें। उसमें लिखा होता है कि किस तक ख़बर पहुंची और किस तक नहीं। जिस तक नहीं पहुंची, उसे ख़ुद कॉल करें।
4. सुरक्षित होने पर **Mark safe / resolve** दबाएं, फिर **I'm safe**।

### चलने से पहले तैयारी

**Emergency Contacts** दबाएं और नाम व फ़ोन नंबर के साथ कम से कम एक व्यक्ति जोड़ें। आप पांच तक जोड़ सकते हैं। SOS दबाने पर ऐप उन्हें मैसेज भेजने की कोशिश करता है।

### Share my live trip

परिवार को मैप पर अपनी लोकेशन दिखाने वाला लिंक भेजने के लिए **Share my live trip** दबाएं। लिंक 4 घंटे चलता है। नया लिंक बनाने पर पुराना बंद हो जाता है।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Reporting incidents and getting help',
        body: `## Report an Incident

Use this when you are safe, to tell Flavrly about something that happened on the road.

1. Open **Safety Centre** and tap **Report an Incident**.
2. Pick a type: **Accident**, **Harassment**, **Vehicle breakdown**, **Theft**, **Unsafe location**, **Customer dispute** or **Something else**.
3. Describe what happened in a sentence or two.
4. If you have a photo, tap **Add a photo**.
5. Tap **Submit report**, then **Submit report** again.

You see **Report saved**. Read the message: it tells you if the team could not be alerted. Your past reports are at the bottom of the screen with their status.

## Messages

Open **Messages** from **Profile** to chat with **Platform Support**. If you ride for one restaurant only, you can also write to **My Restaurant**.

## Help & Support

Open **Help & Support** from **Profile**:

- **Raise a ticket**: add a subject, pick a category (**Payment**, **App bug**, **Order issue**, **KYC**, **Account**, **Safety** or **Other**), describe the problem and tap **Submit ticket**.
- **YOUR TICKETS**: follow your tickets. If one says **Needs your reply**, open it and answer.
- **Help center**: search the help articles. You can also read saved articles without internet.

## Report a bug

If a screen or button in the app does not work (app version 1.1.1 or newer):

1. Stop in a safe place.
2. Tap the small bug tab on the right edge of the screen. The app takes a picture. It takes none on screens with a code, documents or bank details.
3. Write what went wrong and tap **Send report**.

In danger, use 112 and **SOS**, not this.

This course and others are under **Training & Certification** in Profile.`,
        translations: {
          hi: {
            title: 'घटना की रिपोर्ट और मदद पाना',
            body: `## Report an Incident

सड़क पर कुछ हुआ हो तो सुरक्षित होने के बाद Flavrly को यहां बताएं।

1. **Safety Centre** खोलें और **Report an Incident** दबाएं।
2. प्रकार चुनें: **Accident**, **Harassment**, **Vehicle breakdown**, **Theft**, **Unsafe location**, **Customer dispute** या **Something else**।
3. एक-दो वाक्य में लिखें कि क्या हुआ।
4. फ़ोटो हो तो **Add a photo** दबाएं।
5. **Submit report** दबाएं, फिर दोबारा **Submit report** दबाएं।

**Report saved** दिखता है। मैसेज पढ़ें: अगर टीम को अलर्ट नहीं भेजा जा सका, तो उसमें लिखा होता है। आपकी पुरानी रिपोर्ट स्टेटस के साथ स्क्रीन के नीचे दिखती हैं।

## Messages

**Platform Support** से चैट करने के लिए **Profile** से **Messages** खोलें। अगर आप सिर्फ़ एक रेस्टोरेंट के लिए चलाते हैं, तो **My Restaurant** को भी लिख सकते हैं।

## Help & Support

**Profile** से **Help & Support** खोलें:

- **Raise a ticket**: विषय लिखें, कैटेगरी चुनें (**Payment**, **App bug**, **Order issue**, **KYC**, **Account**, **Safety** या **Other**), दिक्कत बताएं और **Submit ticket** दबाएं।
- **YOUR TICKETS**: अपने टिकट देखें। किसी पर **Needs your reply** लिखा हो तो उसे खोलकर जवाब दें।
- **Help center**: मदद के लेख खोजें। सेव हुए लेख इंटरनेट के बिना भी पढ़े जा सकते हैं।

## Report a bug

ऐप की कोई स्क्रीन या बटन काम न करे तो (ऐप वर्शन 1.1.1 या नया):

1. सुरक्षित जगह रुकें।
2. स्क्रीन के दाएं किनारे पर बग वाला छोटा टैब दबाएं। ऐप स्क्रीन की तस्वीर लेता है। कोड, दस्तावेज़ या बैंक की जानकारी वाली स्क्रीन पर तस्वीर नहीं ली जाती।
3. लिखें कि क्या गड़बड़ हुई और **Send report** दबाएं।

ख़तरे में 112 और **SOS** का इस्तेमाल करें, इसका नहीं।

यह कोर्स और बाकी कोर्स Profile में **Training & Certification** के अंदर हैं।`,
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'What happens while you are on a break in the app?',
        options: [
          'You are signed out of the app',
          'The order you are carrying goes to another rider',
          'No new orders come, and the orders you already have stay with you',
          'Your earnings for the day are reset',
        ],
        correctIndex: 2,
        explanation:
          'During a break you get no new orders and the Orders list is empty. Orders you already have stay with you, so finish them.',
        translations: {
          hi: {
            prompt: 'ऐप में ब्रेक पर होने पर क्या होता है?',
            options: [
              'आप ऐप से साइन आउट हो जाते हैं',
              'जो ऑर्डर आपके पास है, वह दूसरे राइडर को चला जाता है',
              'नए ऑर्डर नहीं आते, और जो ऑर्डर पहले से हैं वे आपके पास रहते हैं',
              'दिन की कमाई शून्य हो जाती है',
            ],
            explanation:
              'ब्रेक में नए ऑर्डर नहीं आते और Orders की लिस्ट ख़ाली रहती है। जो ऑर्डर पहले से हैं वे आपके पास रहते हैं, इसलिए उन्हें पूरा करें।',
          },
        },
      },
      {
        prompt: 'The New order ready pop-up appears and you want the order. What do you do?',
        options: [
          'Tap VIEW ORDER, then tap Claim this order on the Orders tab',
          'Tap DISMISS and wait for a call',
          'Do nothing; the order becomes yours after 20 seconds',
          'Raise a ticket and ask for the order',
        ],
        correctIndex: 0,
        explanation:
          'The pop-up only tells you about the order. It is yours when you tap Claim this order. The first rider to claim gets it.',
        translations: {
          hi: {
            prompt: 'New order ready पॉप-अप आता है और आप ऑर्डर लेना चाहते हैं। क्या करें?',
            options: [
              'VIEW ORDER दबाएं, फिर Orders टैब पर Claim this order दबाएं',
              'DISMISS दबाएं और कॉल का इंतज़ार करें',
              'कुछ न करें; 20 सेकंड बाद ऑर्डर आपका हो जाता है',
              'टिकट बनाकर ऑर्डर मांगें',
            ],
            explanation:
              'पॉप-अप सिर्फ़ ऑर्डर के बारे में बताता है। Claim this order दबाने पर ऑर्डर आपका होता है। जो राइडर पहले क्लेम करे, उसे मिलता है।',
          },
        },
      },
      {
        prompt: 'What must you enter before tapping Confirm delivery?',
        options: [
          'The restaurant\'s phone number',
          'The order total',
          'Your own sign-in code',
          'The delivery code the customer gives you',
        ],
        correctIndex: 3,
        explanation:
          'The customer reads their delivery code to you. Type it in and tap Confirm delivery. After five wrong codes the order locks.',
        translations: {
          hi: {
            prompt: 'Confirm delivery दबाने से पहले क्या डालना ज़रूरी है?',
            options: [
              'रेस्टोरेंट का फ़ोन नंबर',
              'ऑर्डर की कुल रकम',
              'आपका अपना साइन-इन कोड',
              'ग्राहक का बताया हुआ डिलीवरी कोड',
            ],
            explanation:
              'ग्राहक आपको अपना डिलीवरी कोड पढ़कर बताता है। उसे टाइप करें और Confirm delivery दबाएं। पांच गलत कोड के बाद ऑर्डर लॉक हो जाता है।',
          },
        },
      },
      {
        prompt: 'You are in danger. What do you do first?',
        options: [
          'Report an incident',
          'Call 112, then trigger SOS in the Safety Centre',
          'Raise a Safety ticket',
          'Trigger SOS and wait for a call back',
        ],
        correctIndex: 1,
        explanation:
          'Always call 112 first. SOS is extra help, and the app shows who it could reach.',
        translations: {
          hi: {
            prompt: 'आप ख़तरे में हैं। सबसे पहले क्या करें?',
            options: [
              'घटना की रिपोर्ट बनाएं',
              '112 पर कॉल करें, फिर Safety Centre में SOS दबाएं',
              'Safety टिकट बनाएं',
              'SOS दबाएं और कॉल आने का इंतज़ार करें',
            ],
            explanation:
              'हमेशा पहले 112 पर कॉल करें। SOS अतिरिक्त मदद है, और ऐप दिखाता है कि ख़बर किस तक पहुंची।',
          },
        },
      },
      {
        prompt: 'Where do you record a vehicle breakdown for the Flavrly team?',
        options: [
          'In the Earnings tab, under Incentives',
          'In Delivery Preferences',
          'In Report an Incident, with the type Vehicle breakdown',
          'In Take a break',
        ],
        correctIndex: 2,
        explanation:
          'Open Safety Centre, tap Report an Incident and choose Vehicle breakdown. If you have an order, use the button on the delivery screen as well.',
        translations: {
          hi: {
            prompt: 'गाड़ी ख़राब होने की जानकारी Flavrly टीम के लिए कहां दर्ज करते हैं?',
            options: [
              'Earnings टैब में, Incentives के अंदर',
              'Delivery Preferences में',
              'Report an Incident में, Vehicle breakdown प्रकार चुनकर',
              'Take a break में',
            ],
            explanation:
              'Safety Centre खोलें, Report an Incident दबाएं और Vehicle breakdown चुनें। आपके पास ऑर्डर हो तो डिलीवरी स्क्रीन का बटन भी इस्तेमाल करें।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 6. Cancellations and unreachable customers
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-cancellations-unreachable',
    title: 'Cancellations and unreachable customers',
    summary:
      'What to do when you cannot reach the customer, when an order is cancelled, or when you cannot finish a delivery. Learn which button to use and what happens next.',
    category: 'CUSTOMER_SERVICE',
    audience: 'RIDER',
    isRequired: false,
    durationMin: 10,
    order: 60,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 0,
    dueDays: 30,
    translations: {
      hi: {
        title: 'कैंसल ऑर्डर और ग्राहक से संपर्क न होना',
        summary:
          'ग्राहक से संपर्क न हो, ऑर्डर कैंसल हो जाए या आप डिलीवरी पूरी न कर सकें, तो क्या करें। जानें कि कौन-सा बटन दबाना है और उसके बाद क्या होता है।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'Before you call it unreachable',
        body: `## Most customers can be found

Before you decide that a customer cannot be reached, check everything the app gives you.

1. Read the **DROP** details again: address, *Floor / flat*, *Landmark* and the *Note*.
2. Check the **CUSTOMER NOTE** for instructions.
3. Knock or ring the bell. Politely ask the security guard, if there is one.
4. Tap **Call customer**, then **Call now**. Flavrly rings your phone first. Pick up, and it connects you to the customer.
5. Wait a few minutes and call again. The customer may be in the lift or unable to hear the phone.

You can call the same customer three times in 10 minutes. If the app cannot place the call, it tells you why.

Stay at the address while you try. Keep the food bag closed so the order stays hot.`,
        translations: {
          hi: {
            title: 'संपर्क नहीं हो रहा, यह मानने से पहले',
            body: `## ज़्यादातर ग्राहक मिल जाते हैं

ग्राहक से संपर्क नहीं हो सकता, यह मानने से पहले ऐप में दी गई पूरी जानकारी देखें।

1. **DROP** की जानकारी दोबारा पढ़ें: पता, *Floor / flat*, *Landmark* और *Note*।
2. निर्देशों के लिए **CUSTOMER NOTE** देखें।
3. दरवाज़ा खटखटाएं या घंटी बजाएं। सिक्योरिटी गार्ड हो तो उससे विनम्रता से पूछें।
4. **Call customer** दबाएं, फिर **Call now**। Flavrly पहले आपके फ़ोन पर घंटी करता है। फ़ोन उठाएं और वह आपको ग्राहक से जोड़ता है।
5. कुछ मिनट रुकें और दोबारा कॉल करें। ग्राहक लिफ़्ट में हो सकता है या उसे फ़ोन सुनाई न दिया हो।

आप एक ग्राहक को 10 मिनट में तीन बार कॉल कर सकते हैं। कॉल न लग पाए तो ऐप कारण बताता है।

कोशिश करते समय पते पर ही रहें। खाने का बैग बंद रखें ताकि ऑर्डर गर्म रहे।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'When you still cannot reach the customer',
        body: `## Tap Customer unreachable

The **Customer unreachable** button appears under the delivery code box after you tap **I've reached the customer**.

1. Tap **Customer unreachable**. The app asks you to call first. Tap **Call customer**, or **I've already called** if you have.
2. Add a short note if you like, for example how many times you called or that the gate is locked.
3. Tap **Alert support**, then **Alert support** again.

The order goes on hold and onto the support team's list.

![The yellow card says to stay at the drop location and check for updates](https://flavrly.in/tutorials/rider-a-unreachable.webp)

- Stay at the drop location with the order. The screen checks for news by itself. You can also tap **Check for updates**.
- If the customer turns up, hand over the order. Type their delivery code and tap **Confirm delivery** as usual.

If the app says you are offline, support was **not** alerted. Try again when you have signal. You can also write to **Platform Support** in **Messages** with the order code.

### Never

- Never type a guessed code. After five wrong codes the order locks.
- Never confirm an order you have not handed over.
- Never leave food at a door or with a guard unless the customer or Flavrly support has told you to.
- Never keep, eat or give away the food, and never open the package.`,
        translations: {
          hi: {
            title: 'जब फिर भी संपर्क न हो',
            body: `## Customer unreachable दबाएं

**I've reached the customer** दबाने के बाद डिलीवरी कोड के बॉक्स के नीचे **Customer unreachable** बटन आता है।

1. **Customer unreachable** दबाएं। ऐप पहले कॉल करने को कहता है। **Call customer** दबाएं, या कॉल कर चुके हों तो **I've already called**।
2. चाहें तो छोटा नोट लिखें, जैसे कितनी बार कॉल किया या गेट बंद है।
3. **Alert support** दबाएं, फिर दोबारा **Alert support** दबाएं।

ऑर्डर होल्ड पर चला जाता है और सपोर्ट टीम की लिस्ट में आ जाता है।

![पीला कार्ड बताता है कि डिलीवरी की जगह पर रुकें और अपडेट देखें](https://flavrly.in/tutorials/rider-a-unreachable.webp)

- ऑर्डर के साथ डिलीवरी की जगह पर ही रुकें। स्क्रीन अपने आप नई जानकारी देखती रहती है। आप **Check for updates** भी दबा सकते हैं।
- ग्राहक आ जाए तो ऑर्डर दे दें। उसका डिलीवरी कोड टाइप करें और हमेशा की तरह **Confirm delivery** दबाएं।

अगर ऐप कहे कि आप ऑफ़लाइन हैं, तो सपोर्ट को अलर्ट **नहीं** गया। नेटवर्क आने पर दोबारा कोशिश करें। आप **Messages** में ऑर्डर कोड के साथ **Platform Support** को भी लिख सकते हैं।

### कभी नहीं

- अंदाज़े से कोड कभी न डालें। पांच गलत कोड के बाद ऑर्डर लॉक हो जाता है।
- जो ऑर्डर दिया नहीं, उसे कभी कन्फ़र्म न करें।
- जब तक ग्राहक या Flavrly सपोर्ट न कहे, खाना दरवाज़े पर या गार्ड के पास न छोड़ें।
- खाना न अपने पास रखें, न खाएं, न किसी को दें, और पैकेट कभी न खोलें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'When an order is cancelled',
        body: `## How a cancellation looks in the app

If an order is cancelled while you are on it, it is no longer an active delivery. When you open it, the screen shows **Not an active delivery**. If support closed the order, you may see **Closed by Flavrly support**. Tap **Back to home**.

### What to do

- If you have not picked up the food, you do not need to go to the restaurant for that order.
- If you have the food with you, **do not throw it away or keep it**. Write to **Platform Support** in **Messages** or raise an **Order issue** ticket. Ask what to do with it.
- If you think an order disappeared by mistake, contact Platform Support with the order code.

### Your pay

If an order is cancelled after you picked it up, you get the cancellation pay instead of the full pay. How much depends on Flavrly's pay rule. In the **Earnings** tab the order code then ends with **(cancelled)**. There is no pay for an order cancelled before pickup.

### Wrong or unsafe address

- If the address looks wrong, call the customer first. If that does not help, contact Platform Support.
- If the place feels unsafe, do not go in. Contact support. In danger, call 112 first, then use SOS in the **Safety Centre**.`,
        translations: {
          hi: {
            title: 'जब ऑर्डर कैंसल हो जाए',
            body: `## ऐप में कैंसल ऑर्डर कैसा दिखता है

अगर आपके पास रहते हुए ऑर्डर कैंसल हो जाए, तो वह चालू डिलीवरी नहीं रहता। उसे खोलने पर **Not an active delivery** दिखता है। अगर सपोर्ट ने ऑर्डर बंद किया है, तो **Closed by Flavrly support** दिख सकता है। **Back to home** दबाएं।

### क्या करें

- अगर आपने खाना नहीं उठाया है, तो उस ऑर्डर के लिए रेस्टोरेंट जाने की ज़रूरत नहीं।
- अगर खाना आपके पास है, तो **उसे न फेंकें, न अपने पास रखें**। **Messages** में **Platform Support** को लिखें या **Order issue** टिकट बनाएं। पूछें कि खाने का क्या करना है।
- अगर लगे कि ऑर्डर गलती से हट गया, तो ऑर्डर कोड के साथ Platform Support से संपर्क करें।

### आपकी कमाई

अगर ऑर्डर आपके उठाने के बाद कैंसल हुआ, तो पूरी कमाई की जगह कैंसलेशन की रकम मिलती है। कितनी मिलेगी, यह Flavrly के पे नियम पर निर्भर है। **Earnings** टैब में ऑर्डर कोड के आख़िर में **(cancelled)** दिखता है। पिकअप से पहले कैंसल हुए ऑर्डर पर कमाई नहीं मिलती।

### गलत या असुरक्षित पता

- पता गलत लगे तो पहले ग्राहक को कॉल करें। बात न बने तो Platform Support से संपर्क करें।
- जगह असुरक्षित लगे तो अंदर न जाएं। सपोर्ट से संपर्क करें। ख़तरे में पहले 112 पर कॉल करें, फिर **Safety Centre** में SOS दबाएं।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'When you cannot finish a delivery',
        body: `## Get safe first

Your vehicle may break down, you may have an accident, or you may feel unwell. Move to a safe place first. In danger, call 112, then use SOS in the **Safety Centre**.

## Before you pick up the order

1. Open the delivery and tap **Can't do this pickup**.
2. Choose a reason: **Vehicle problem**, **Personal emergency**, **Restaurant too busy**, **Items out of stock**, **Restaurant closed** or **Other**.
3. Tap **Give up pickup**, then **Give up pickup** again.

The order goes back to other riders.

## After you pick up the order

1. Tap **Can't deliver**.
2. Choose a reason: **Customer unreachable**, **Wrong address**, **Vehicle problem**, **Personal emergency** or **Other**.
3. Tap **Mark failed**, then **Mark failed** again.

![The reasons under Can't deliver](https://flavrly.in/tutorials/rider-a-cant-deliver.webp)

**Mark failed** ends the delivery and cannot be undone in the app. The Flavrly team checks what happened. If it was not your fault, you get the full amount for the trip. If it was your fault, there is no pay. If the customer only does not answer, use **Customer unreachable** at the door instead. Then write to **Platform Support** with the order code and ask what to do with the food.

For **Other**, you must write what happened.

## Afterwards

After a breakdown or an accident, also file **Report an Incident** in the Safety Centre.

## Orders you do not want

- On the **New order ready** pop-up, tap **DISMISS**.
- On the **Orders** tab, do not claim an order you cannot take.
- On a **Quick batch offer**, tap **Decline**.`,
        translations: {
          hi: {
            title: 'जब आप डिलीवरी पूरी न कर सकें',
            body: `## पहले सुरक्षित हों

गाड़ी ख़राब हो सकती है, एक्सीडेंट हो सकता है या तबीयत बिगड़ सकती है। पहले सुरक्षित जगह पर जाएं। ख़तरे में 112 पर कॉल करें, फिर **Safety Centre** में SOS दबाएं।

## ऑर्डर उठाने से पहले

1. डिलीवरी खोलें और **Can't do this pickup** दबाएं।
2. कारण चुनें: **Vehicle problem**, **Personal emergency**, **Restaurant too busy**, **Items out of stock**, **Restaurant closed** या **Other**।
3. **Give up pickup** दबाएं, फिर दोबारा **Give up pickup** दबाएं।

ऑर्डर दूसरे राइडरों को वापस चला जाता है।

## ऑर्डर उठाने के बाद

1. **Can't deliver** दबाएं।
2. कारण चुनें: **Customer unreachable**, **Wrong address**, **Vehicle problem**, **Personal emergency** या **Other**।
3. **Mark failed** दबाएं, फिर दोबारा **Mark failed** दबाएं।

![Can't deliver के अंदर के कारण](https://flavrly.in/tutorials/rider-a-cant-deliver.webp)

**Mark failed** से डिलीवरी ख़त्म हो जाती है और इसे ऐप में वापस नहीं लिया जा सकता। Flavrly टीम देखती है कि क्या हुआ। गलती आपकी न हो, तो ट्रिप की पूरी रकम मिलती है। गलती आपकी हो, तो पैसा नहीं मिलता। अगर ग्राहक सिर्फ़ जवाब नहीं दे रहा, तो दरवाज़े पर इसकी जगह **Customer unreachable** दबाएं। इसके बाद ऑर्डर कोड के साथ **Platform Support** को लिखें और पूछें कि खाने का क्या करना है।

**Other** चुनने पर यह लिखना ज़रूरी है कि क्या हुआ।

## इसके बाद

गाड़ी ख़राब होने या एक्सीडेंट के बाद Safety Centre में **Report an Incident** भी भरें।

## जो ऑर्डर नहीं लेना है

- **New order ready** पॉप-अप पर **DISMISS** दबाएं।
- **Orders** टैब पर वह ऑर्डर क्लेम न करें जिसे आप नहीं ले सकते।
- **Quick batch offer** पर **Decline** दबाएं।`,
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'You reach the address but nobody answers the door. What should you do first?',
        options: [
          'Leave the food at the door and confirm delivery',
          'Check the DROP details and customer note, then tap Call customer',
          'Go offline and take the food home',
          'Return the food to the restaurant immediately',
        ],
        correctIndex: 1,
        explanation:
          'Start with what the app gives you: read the address, landmark and notes again, then call the customer. Try again after a few minutes.',
        translations: {
          hi: {
            prompt: 'आप पते पर पहुंचे, लेकिन कोई दरवाज़ा नहीं खोल रहा। सबसे पहले क्या करें?',
            options: [
              'खाना दरवाज़े पर छोड़कर डिलीवरी कन्फ़र्म कर दें',
              'DROP की जानकारी और ग्राहक का नोट देखें, फिर Call customer दबाएं',
              'ऑफ़लाइन होकर खाना घर ले जाएं',
              'खाना तुरंत रेस्टोरेंट को लौटा दें',
            ],
            explanation:
              'ऐप में दी गई जानकारी से शुरू करें: पता, लैंडमार्क और नोट दोबारा पढ़ें, फिर ग्राहक को कॉल करें। कुछ मिनट बाद फिर कोशिश करें।',
          },
        },
      },
      {
        prompt: 'You have called twice and waited, and the customer is still unreachable. What is next?',
        options: [
          'Tap Customer unreachable, alert support and stay at the drop location',
          'Guess the delivery code',
          'Give the food to the security guard without asking anyone',
          'Eat the food since it will go cold',
        ],
        correctIndex: 0,
        explanation:
          'Tap Customer unreachable and confirm with Alert support. Stay at the drop location with the order and check the screen for updates.',
        translations: {
          hi: {
            prompt: 'आपने दो बार कॉल किया और इंतज़ार किया, फिर भी ग्राहक से संपर्क नहीं हुआ। अब क्या करें?',
            options: [
              'Customer unreachable दबाएं, सपोर्ट को अलर्ट करें और डिलीवरी की जगह पर रुकें',
              'डिलीवरी कोड का अंदाज़ा लगाएं',
              'बिना किसी से पूछे खाना सिक्योरिटी गार्ड को दे दें',
              'खाना ठंडा हो जाएगा, इसलिए ख़ुद खा लें',
            ],
            explanation:
              'Customer unreachable दबाएं और Alert support से कन्फ़र्म करें। ऑर्डर के साथ डिलीवरी की जगह पर रुकें और स्क्रीन पर अपडेट देखते रहें।',
          },
        },
      },
      {
        prompt: 'An order is cancelled after you picked it up. What happens to your pay?',
        options: [
          'You must pay for the food',
          'You always get the full pay',
          'You are paid twice',
          'You get the cancellation pay, and the order code ends with (cancelled) in Earnings',
        ],
        correctIndex: 3,
        explanation:
          'After pickup, the cancellation pay from the pay rule replaces the full pay. If you hold the food, ask Platform Support what to do with it.',
        translations: {
          hi: {
            prompt: 'ऑर्डर आपके उठाने के बाद कैंसल हो जाता है। आपकी कमाई का क्या होता है?',
            options: [
              'आपको खाने के पैसे देने होंगे',
              'हमेशा पूरी कमाई मिलती है',
              'कमाई दो बार मिलती है',
              'कैंसलेशन की रकम मिलती है, और Earnings में ऑर्डर कोड के आख़िर में (cancelled) दिखता है',
            ],
            explanation:
              'पिकअप के बाद पूरी कमाई की जगह पे नियम की कैंसलेशन रकम मिलती है। खाना आपके पास हो तो Platform Support से पूछें कि उसका क्या करना है।',
          },
        },
      },
      {
        prompt: 'You claimed an order, but your bike breaks down before you reach the restaurant. What do you do in the app?',
        options: [
          'Tap Mark failed on the next order',
          'Switch yourself offline; the order cancels itself',
          'Tap Can\'t do this pickup, choose Vehicle problem and tap Give up pickup',
          'Confirm the delivery and explain later',
        ],
        correctIndex: 2,
        explanation:
          'Before pickup, Can\'t do this pickup gives the order back to other riders. After pickup the button is called Can\'t deliver.',
        translations: {
          hi: {
            prompt: 'आपने ऑर्डर क्लेम किया, लेकिन रेस्टोरेंट पहुंचने से पहले बाइक ख़राब हो गई। ऐप में क्या करें?',
            options: [
              'अगले ऑर्डर पर Mark failed दबाएं',
              'ऑफ़लाइन हो जाएं; ऑर्डर अपने आप कैंसल हो जाता है',
              'Can\'t do this pickup दबाएं, Vehicle problem चुनें और Give up pickup दबाएं',
              'डिलीवरी कन्फ़र्म कर दें और बाद में बताएं',
            ],
            explanation:
              'पिकअप से पहले Can\'t do this pickup से ऑर्डर दूसरे राइडरों को वापस चला जाता है। पिकअप के बाद बटन का नाम Can\'t deliver होता है।',
          },
        },
      },
      {
        prompt: 'When may you leave an order at the door or with a security guard?',
        options: [
          'Whenever the customer does not answer within one minute',
          'Only when the customer or Flavrly support has told you to',
          'Always, to save time',
          'Only on cash orders',
        ],
        correctIndex: 1,
        explanation:
          'Leave an order only when the customer or Flavrly support asks you to. Otherwise stay with it and wait for instructions.',
        translations: {
          hi: {
            prompt: 'ऑर्डर दरवाज़े पर या सिक्योरिटी गार्ड के पास कब छोड़ सकते हैं?',
            options: [
              'जब ग्राहक एक मिनट में जवाब न दे',
              'सिर्फ़ जब ग्राहक या Flavrly सपोर्ट ऐसा कहे',
              'हमेशा, समय बचाने के लिए',
              'सिर्फ़ कैश ऑर्डर पर',
            ],
            explanation:
              'ऑर्डर तभी छोड़ें जब ग्राहक या Flavrly सपोर्ट कहे। नहीं तो उसके साथ रुकें और निर्देश का इंतज़ार करें।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 7. Weather and night riding
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-weather-night-riding',
    title: 'Riding in bad weather and at night',
    summary:
      'Stay safe in monsoon rain, summer heat, winter fog and after dark: how to ride, what to wear, how to protect the food, and when to stop.',
    category: 'SAFETY',
    audience: 'RIDER',
    isRequired: false,
    durationMin: 12,
    order: 70,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 0,
    dueDays: 30,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Monsoon riding',
        body: `## Rain changes everything

Wet roads are slippery, brakes take longer to work, and potholes hide under water. Ride slower than you think you need to.

### On the road

- Reduce speed and double your gap from the vehicle in front.
- Brake gently and early. Use both brakes together; do not grab the front brake hard.
- Avoid painted road markings, metal covers and leaves. They are extra slippery when wet.
- **Do not ride through water when you cannot see the bottom.** It can hide open drains, manholes or deep potholes. Find another route.
- If your engine stalls in water, do not keep restarting it. Push the vehicle to higher ground.
- During heavy lightning, stop in a safe building, not under a tree or a metal shed.

### Gear

- A proper two-piece raincoat is safer than an umbrella or a loose poncho. Never ride holding an umbrella.
- Keep your visor clean; an anti-fog visor helps.
- Use a waterproof pouch for your phone.
- Use a rain cover on your delivery bag so the food stays dry.

If waterlogging makes riding unsafe, take a break or go offline. Flavrly may add a rain bonus to orders in bad weather. No bonus is worth an accident.`,
      },
      {
        kind: 'TEXT',
        title: 'Summer heat',
        body: `## Heat wears you down quietly

Hours in the sun and hot traffic can cause heat exhaustion before you notice it.

### Stay cool

- Drink water regularly, even when you are not thirsty. Carry a bottle.
- Take short breaks in the shade. Tap **Take a break** on the Home screen so no new orders come.
- Wear light, breathable clothing under your jacket. Keep your helmet on; a helmet liner or cloth helps with sweat.
- Eat light meals during the day.

### Warning signs of heat illness

- Headache, dizziness or feeling faint
- Very heavy sweating, or no sweating at all with hot, dry skin
- Nausea or muscle cramps
- Confusion

If you notice these, stop riding, move to shade, drink water and rest. If you feel confused or faint, call 112 or ask someone to get help.

### Protect the food too

Keep your bag closed and out of direct sun while you wait. Cold items warm up fast in summer, so go straight from pickup to the customer.`,
      },
      {
        kind: 'TEXT',
        title: 'Fog and night riding',
        body: `## When you cannot see far

In winter fog and at night, other road users may not see you, and you may not see them.

### Fog

- Slow right down. Ride at a speed that lets you stop within the distance you can see.
- Use your **low beam**. High beam reflects off fog and makes it harder to see.
- Keep a larger gap and avoid overtaking.
- Follow the left edge of the road and lane markings, not the tail light of a fast vehicle.
- If the fog is too thick to see the road, pull over somewhere safe and wait.

### At night

- Check your headlight, tail light and indicators before you go online.
- Wear reflective clothing or a reflective vest so drivers see you.
- Choose well-lit main roads over dark shortcuts, even if they are a little longer.
- Watch out for unlit vehicles, stray animals and speed breakers.
- Keep your phone charged.
- Use **Share my live trip** in **Safety Centre** to send family a link with your live location. It works for 4 hours.

Trust your instincts. If a drop-off feels unsafe, contact support before going in. In danger, call 112 first, then trigger **SOS**.`,
      },
      {
        kind: 'CHECKLIST',
        title: 'Bad-weather and night shift checklist',
        body: 'Before a monsoon, summer or late-night shift, check you have these.',
        checklistItems: [
          'Two-piece raincoat that does not flap or block your view',
          'Waterproof pouch for your phone',
          'Rain cover for your delivery bag',
          'Clean visor, anti-fog if possible',
          'Water bottle',
          'Reflective clothing or vest',
          'Headlight, tail light and indicators working',
          'Phone fully charged, and a power bank',
          'Emergency contacts saved in the app',
        ],
      },
    ],
    questions: [
      {
        prompt: 'The road ahead is flooded and you cannot see how deep the water is. What should you do?',
        options: [
          'Ride through fast so the engine does not stall',
          'Follow a car through it',
          'Find another route instead of riding through',
          'Ride through on the footpath',
        ],
        correctIndex: 2,
        explanation:
          'Water can hide open drains, manholes and deep potholes. If you cannot see the bottom, find another route.',
      },
      {
        prompt: 'Which headlight setting is best in thick fog?',
        options: [
          'Low beam',
          'High beam',
          'No headlight, to avoid glare',
          'Flash the high beam constantly',
        ],
        correctIndex: 0,
        explanation:
          'High beam reflects off fog and reduces what you can see. Use low beam and slow down.',
      },
      {
        prompt: 'It is a hot afternoon and you feel dizzy with a headache. What should you do?',
        options: [
          'Ride faster to finish and go home',
          'Drink a cold soft drink and keep riding',
          'Take off your helmet to cool down while riding',
          'Stop, move to shade, drink water and rest before riding again',
        ],
        correctIndex: 3,
        explanation:
          'These are signs of heat illness. Stop, cool down and rehydrate. If you feel confused or faint, get help.',
      },
      {
        prompt: 'It starts raining heavily. What is the right way to brake?',
        options: [
          'Grab the front brake hard',
          'Brake gently and early, using both brakes',
          'Use only the rear brake and skid to a stop',
          'Do not brake; use the engine only',
        ],
        correctIndex: 1,
        explanation:
          'Wet roads need longer stopping distances. Brake early and smoothly with both brakes to avoid skidding.',
      },
      {
        prompt: 'You are riding late at night. Which app feature lets your family follow your location?',
        options: [
          'Payouts',
          'Delivery Preferences',
          'Share my live trip in Safety Centre',
          'Refer & Earn',
        ],
        correctIndex: 2,
        explanation:
          'Share my live trip in Safety Centre sends a live-location link that works for 4 hours.',
      },
    ],
  },
];

/**
 * Flavrly training library: more modules for delivery riders (getting started,
 * pay, shifts and preferences, Safety Centre). Seed data only. Button labels
 * and rules are taken from apps/rider-native and the rider API.
 */
import type { SeedModule } from '../types';

export const RIDER_MORE_MODULES: SeedModule[] = [
  // ───────────────────────────────────────────────────────────────────────────
  // 1. Getting started
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-getting-started',
    title: 'Getting started as a Flavrly rider',
    summary: 'Install the app, sign in with your code, set up your profile, upload your documents and go online for the first time.',
    category: 'ONBOARDING',
    audience: 'RIDER',
    isRequired: false,
    durationMin: 12,
    order: 80,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    translations: {
      hi: {
        title: 'Flavrly राइडर के रूप में शुरुआत',
        summary: 'ऐप इंस्टॉल करें, कोड से साइन इन करें, प्रोफ़ाइल बनाएं, दस्तावेज़ अपलोड करें और पहली बार ऑनलाइन जाएं।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'Install the app and sign in',
        body: `## Install the app

The rider app is for Android phones. You download it from the Flavrly website.

1. Open **flavrly.in/rider-app** in the browser on your phone.
2. Tap **Download the Rider app**. If you see the rider agreement, read it, tick the box and tap **Accept and download**.
3. Open the downloaded file.
4. If Android blocks the file, open the settings it offers and switch on **Allow from this source**. Then go back.
5. Tap **Install**, then **Open**.

Install the app only from flavrly.in. Never install a copy that someone sends you in a chat.

## Sign in

There is no password. Your number must already be registered as a rider.

1. Type your 10-digit mobile number after **+91**.
2. Tap **Send verification code**.
3. Type the code you receive. It comes by SMS or WhatsApp.
4. Tap **Verify & continue**.

If no code comes, check the number and wait a minute. Then tap **Didn't get it? Resend code**. A number that is not registered gets no code.

### Keep your account safe

- Never tell anyone your sign-in code.
- You can use the app on one phone at a time. When you sign in on a new phone, the old phone is signed out.`,
        translations: {
          hi: {
            title: 'ऐप इंस्टॉल करें और साइन इन करें',
            body: `## ऐप इंस्टॉल करें

राइडर ऐप Android फ़ोन के लिए है। इसे Flavrly की वेबसाइट से डाउनलोड करें।

1. फ़ोन के ब्राउज़र में **flavrly.in/rider-app** खोलें।
2. **Download the Rider app** दबाएं। अगर राइडर एग्रीमेंट दिखे, तो उसे पढ़ें, बॉक्स पर टिक करें और **Accept and download** दबाएं।
3. डाउनलोड हुई फ़ाइल खोलें।
4. अगर Android फ़ाइल को रोके, तो वह जो सेटिंग दिखाए उसे खोलें और **Allow from this source** चालू करें। फिर वापस आएं।
5. **Install** दबाएं, फिर **Open** दबाएं।

ऐप सिर्फ़ flavrly.in से इंस्टॉल करें। चैट में किसी की भेजी हुई कॉपी कभी इंस्टॉल न करें।

## साइन इन करें

कोई पासवर्ड नहीं है। आपका नंबर पहले से राइडर के रूप में दर्ज होना चाहिए।

1. **+91** के बाद अपना 10 अंकों का मोबाइल नंबर लिखें।
2. **Send verification code** दबाएं।
3. आपको मिला कोड लिखें। यह SMS या WhatsApp पर आता है।
4. **Verify & continue** दबाएं।

अगर कोड न आए, तो नंबर जांचें और एक मिनट रुकें। फिर **Didn't get it? Resend code** दबाएं। जो नंबर दर्ज नहीं है, उस पर कोड नहीं आता।

### अपना अकाउंट सुरक्षित रखें

- अपना साइन-इन कोड कभी किसी को न बताएं।
- ऐप एक समय में एक ही फ़ोन पर चलता है। नए फ़ोन पर साइन इन करने पर पुराना फ़ोन साइन आउट हो जाता है।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Your profile and your documents',
        body: `## Your profile

Open the **Profile** tab.

- Tap your photo to take or choose a new one.
- Tap **Edit name**, change your name and tap **Save**.
- Under your name you see your rider type. A **Fleet rider** can get orders from many restaurants. A **Dedicated rider** rides for one restaurant or its group.

To change your phone number, ask the Flavrly team.

## The documents you need

- One identity document: **Aadhaar card** or **PAN card**. You do not need both.
- **Driving licence**
- **Vehicle RC**
- **Vehicle insurance**

With a bicycle you only need the identity document.

![A document card with its status](https://flavrly.in/tutorials/rider-b-documents.webp)

## Upload a document

1. In **Profile**, tap **Upload or update documents**.
2. The first time, read the notice. If you agree, tap **I agree to Flavrly using my documents for these checks**.
3. Find the document and tap **Upload**.
4. Type the document number. If the form asks for an expiry date, write year, month and day, for example 2028-02-03.
5. Tap **Camera**, **Gallery** or **PDF** and choose the file. The limit is 8 MB.
6. Tap **Submit**.

Take the photo in good light. All text must be easy to read. In an Aadhaar picture you may hide the first 8 digits.`,
        translations: {
          hi: {
            title: 'आपकी प्रोफ़ाइल और दस्तावेज़',
            body: `## आपकी प्रोफ़ाइल

**Profile** टैब खोलें।

- नई फ़ोटो लेने या चुनने के लिए अपनी फ़ोटो दबाएं।
- **Edit name** दबाएं, नाम बदलें और **Save** दबाएं।
- नाम के नीचे आपका राइडर टाइप दिखता है। **Fleet rider** को कई रेस्टोरेंट के ऑर्डर मिल सकते हैं। **Dedicated rider** एक रेस्टोरेंट या उसके ग्रुप के लिए चलता है।

फ़ोन नंबर बदलने के लिए Flavrly टीम से कहें।

## ज़रूरी दस्तावेज़

- पहचान का एक दस्तावेज़: **Aadhaar card** या **PAN card**। दोनों ज़रूरी नहीं हैं।
- **Driving licence**
- **Vehicle RC**
- **Vehicle insurance**

साइकिल के लिए सिर्फ़ पहचान का दस्तावेज़ चाहिए।

![दस्तावेज़ का कार्ड और उसका स्टेटस](https://flavrly.in/tutorials/rider-b-documents.webp)

## दस्तावेज़ अपलोड करें

1. **Profile** में **Upload or update documents** दबाएं।
2. पहली बार सूचना पढ़ें। अगर आप सहमत हैं, तो **I agree to Flavrly using my documents for these checks** दबाएं।
3. दस्तावेज़ ढूंढें और **Upload** दबाएं।
4. दस्तावेज़ का नंबर लिखें। अगर फ़ॉर्म समाप्ति की तारीख मांगे, तो साल, महीना और दिन लिखें, जैसे 2028-02-03।
5. **Camera**, **Gallery** या **PDF** दबाएं और फ़ाइल चुनें। सीमा 8 MB है।
6. **Submit** दबाएं।

फ़ोटो अच्छी रोशनी में लें। सारे अक्षर साफ़ पढ़े जाने चाहिए। Aadhaar की फ़ोटो में आप पहले 8 अंक छिपा सकते हैं।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'What each document status means',
        body: `## Read the status on each card

- **Missing**: you have not uploaded it. If it is the second identity document, you can leave it.
- **Pending review**: the Flavrly team has not finished checking it. Wait.
- **Approved**: the document was accepted.
- **Expires in** some days: it is still valid, but it runs out within 30 days. Upload the new one when you have it.
- **Rejected**: it was not accepted. Read the reason on the card, fix the problem and tap **Re-upload**.
- **Expired**: the date has passed. Upload a valid document now.

## Documents and going online

Every required document must be approved before you can go online. Flavrly controls this rule. If something is missing, the app says **Documents needed** and names it. Tap **Upload documents** to go to the right screen.

### Before you tap Replace

**Replace** sends the document back for checking. While it waits, you may not be able to go online. Replace an approved document only when you have a new one, and not in the middle of your working day.`,
        translations: {
          hi: {
            title: 'दस्तावेज़ के हर स्टेटस का मतलब',
            body: `## हर कार्ड पर स्टेटस पढ़ें

- **Missing**: आपने इसे अपलोड नहीं किया है। अगर यह पहचान का दूसरा दस्तावेज़ है, तो इसे छोड़ सकते हैं।
- **Pending review**: Flavrly टीम की जांच पूरी नहीं हुई है। इंतज़ार करें।
- **Approved**: दस्तावेज़ मंज़ूर हो गया।
- **Expires in** और कुछ दिन: दस्तावेज़ अभी वैध है, लेकिन 30 दिन के अंदर खत्म होगा। नया मिलते ही अपलोड करें।
- **Rejected**: दस्तावेज़ मंज़ूर नहीं हुआ। कार्ड पर कारण पढ़ें, दिक्कत ठीक करें और **Re-upload** दबाएं।
- **Expired**: तारीख निकल चुकी है। वैध दस्तावेज़ अभी अपलोड करें।

## दस्तावेज़ और ऑनलाइन जाना

ऑनलाइन जाने से पहले हर ज़रूरी दस्तावेज़ मंज़ूर होना चाहिए। यह नियम Flavrly तय करता है। कुछ कम हो, तो ऐप **Documents needed** दिखाता है और उसका नाम बताता है। सही स्क्रीन पर जाने के लिए **Upload documents** दबाएं।

### Replace दबाने से पहले

**Replace** दबाकर नई कॉपी भेजने पर दस्तावेज़ फिर से जांच में जाता है। जांच चलने तक हो सकता है कि आप ऑनलाइन न जा पाएं। मंज़ूर दस्तावेज़ तभी बदलें जब आपके पास नया हो, और काम के बीच में न बदलें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Your first time online',
        body: `## Switch yourself online

1. Open **Home**.
2. Tap the switch on the card **You're offline**.
3. If your phone asks for location, keep **Precise** selected and tap **While using the app**.
4. Read the screen **Location while you're online** and tap **Continue**.
5. Choose **Allow all the time**, then go back to the app.
6. Check that the card says **You're online**.

![The online switch on Home](https://flavrly.in/tutorials/rider-b-go-online.webp)

Also allow notifications, so that you hear new orders.

## Why "all the time"?

With this setting you stay online when the phone is locked or when you use Google Maps. Flavrly uses your location only while you are online or on a delivery. It stops when you go offline. If you open a delivery you have not finished, sharing starts again until that delivery ends.

## If the app sets you offline

If Flavrly cannot reach your app for over 2 minutes, you are set offline and get no new orders. Check these things, then go online again:

- Your internet works.
- Location is on and set to **Allow all the time**.
- The app is still running.

Go offline yourself when you finish work.`,
        translations: {
          hi: {
            title: 'पहली बार ऑनलाइन',
            body: `## खुद को ऑनलाइन करें

1. **Home** खोलें।
2. **You're offline** कार्ड पर स्विच दबाएं।
3. फ़ोन लोकेशन मांगे, तो **Precise** चुना रहने दें और **While using the app** दबाएं।
4. **Location while you're online** स्क्रीन पढ़ें और **Continue** दबाएं।
5. **Allow all the time** चुनें, फिर ऐप पर वापस आएं।
6. देखें कि कार्ड पर **You're online** लिखा है।

![Home पर ऑनलाइन स्विच](https://flavrly.in/tutorials/rider-b-go-online.webp)

नोटिफ़िकेशन की अनुमति भी दें, ताकि नए ऑर्डर की आवाज़ सुनाई दे।

## "all the time" क्यों?

इस सेटिंग से आप फ़ोन लॉक होने पर या Google Maps चलाते समय भी ऑनलाइन रहते हैं। Flavrly आपकी लोकेशन सिर्फ़ तब लेता है जब आप ऑनलाइन हों या डिलीवरी पर हों। ऑफ़लाइन होते ही यह रुक जाता है।

## अगर ऐप आपको ऑफ़लाइन कर दे

अगर Flavrly 2 मिनट से ज़्यादा आपके ऐप से संपर्क न कर पाए, तो आप ऑफ़लाइन कर दिए जाते हैं और नए ऑर्डर नहीं आते। ये चीज़ें जांचें, फिर ऑनलाइन जाएं:

- इंटरनेट चल रहा है।
- लोकेशन चालू है और **Allow all the time** पर है।
- ऐप चल रहा है।

काम खत्म होने पर खुद ऑफ़लाइन हो जाएं।`,
          },
        },
      },
      {
        kind: 'CHECKLIST',
        title: 'Ready for your first order',
        body: 'Go through this list before your first order.',
        checklistItems: [
          'I installed the app from flavrly.in',
          'I signed in with my own registered number',
          'My name and photo are correct',
          'My identity document, licence, RC and insurance show Approved',
          'Location is set to Allow all the time and notifications are on',
          'I added at least one emergency contact in the Safety Centre',
          `Home shows You're online`,
        ],
        translations: {
          hi: {
            title: 'पहले ऑर्डर के लिए तैयार',
            body: 'पहले ऑर्डर से पहले यह सूची देख लें।',
            checklistItems: [
              'मैंने ऐप flavrly.in से इंस्टॉल किया है',
              'मैंने अपने दर्ज नंबर से साइन इन किया है',
              'मेरा नाम और फ़ोटो सही हैं',
              'मेरे पहचान दस्तावेज़, लाइसेंस, RC और इंश्योरेंस पर Approved दिखता है',
              'लोकेशन Allow all the time पर है और नोटिफ़िकेशन चालू हैं',
              'मैंने Safety Centre में कम से कम एक इमरजेंसी कॉन्टैक्ट जोड़ा है',
              `Home पर You're online दिखता है`,
            ],
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'Where do you get the Flavrly rider app?',
        options: ['From a file a friend sends in a chat', 'From flavrly.in/rider-app', 'From any app website'],
        correctIndex: 1,
        explanation: 'Download the app only from flavrly.in/rider-app. A copy from someone else may not be the real app.',
        translations: {
          hi: {
            prompt: 'Flavrly राइडर ऐप कहां से लेना चाहिए?',
            options: ['दोस्त की चैट में भेजी फ़ाइल से', 'flavrly.in/rider-app से', 'किसी भी ऐप वाली वेबसाइट से'],
            explanation: 'ऐप सिर्फ़ flavrly.in/rider-app से डाउनलोड करें। किसी और से मिली कॉपी असली ऐप नहीं भी हो सकती है।',
          },
        },
      },
      {
        prompt: 'What do you need to sign in?',
        options: [
          'A password from your restaurant',
          'Your Aadhaar number',
          'Your email address and a password',
          'Your registered mobile number and the code sent to it',
        ],
        correctIndex: 3,
        explanation: 'There is no password. The code comes to your registered number by SMS or WhatsApp.',
        translations: {
          hi: {
            prompt: 'साइन इन करने के लिए क्या चाहिए?',
            options: [
              'रेस्टोरेंट से मिला पासवर्ड',
              'आपका Aadhaar नंबर',
              'आपका ईमेल और पासवर्ड',
              'आपका दर्ज मोबाइल नंबर और उस पर आया कोड',
            ],
            explanation: 'कोई पासवर्ड नहीं है। कोड आपके दर्ज नंबर पर SMS या WhatsApp से आता है।',
          },
        },
      },
      {
        prompt: 'Which identity document must you upload?',
        options: ['Aadhaar card or PAN card, one is enough', 'Both Aadhaar card and PAN card', 'No identity document is needed'],
        correctIndex: 0,
        explanation: 'One of the two is enough. For a motor vehicle you also need a driving licence, vehicle RC and vehicle insurance.',
        translations: {
          hi: {
            prompt: 'पहचान का कौन-सा दस्तावेज़ अपलोड करना ज़रूरी है?',
            options: ['Aadhaar card या PAN card, एक काफ़ी है', 'Aadhaar card और PAN card दोनों', 'पहचान का कोई दस्तावेज़ ज़रूरी नहीं'],
            explanation: 'दोनों में से एक काफ़ी है। मोटर गाड़ी के लिए ड्राइविंग लाइसेंस, गाड़ी की RC और इंश्योरेंस भी चाहिए।',
          },
        },
      },
      {
        prompt: 'Your licence shows Rejected. What should you do?',
        options: [
          'Wait until it changes by itself',
          'Make a new rider account',
          'Read the reason on the card, fix it and tap Re-upload',
          'Upload your PAN card in its place',
        ],
        correctIndex: 2,
        explanation: 'The card shows why the document was not accepted. Fix that problem and upload it again.',
        translations: {
          hi: {
            prompt: 'आपके लाइसेंस पर Rejected दिखता है। क्या करना चाहिए?',
            options: [
              'अपने आप बदलने का इंतज़ार करें',
              'नया राइडर अकाउंट बनाएं',
              'कार्ड पर कारण पढ़ें, ठीक करें और Re-upload दबाएं',
              'उसकी जगह PAN card अपलोड करें',
            ],
            explanation: 'कार्ड पर लिखा होता है कि दस्तावेज़ क्यों मंज़ूर नहीं हुआ। वह दिक्कत ठीक करें और दोबारा अपलोड करें।',
          },
        },
      },
      {
        prompt: 'Which location setting keeps you online when the phone is locked?',
        options: [`Don't allow`, 'Allow all the time', 'While using the app'],
        correctIndex: 1,
        explanation: 'With Allow all the time, tracking continues when the phone is locked or Google Maps is open. It stops when you go offline, unless you open an unfinished delivery.',
        translations: {
          hi: {
            prompt: 'फ़ोन लॉक होने पर कौन-सी लोकेशन सेटिंग आपको ऑनलाइन रखती है?',
            options: [`Don't allow`, 'Allow all the time', 'While using the app'],
            explanation: 'Allow all the time से फ़ोन लॉक होने या Google Maps खुला होने पर भी ट्रैकिंग चलती है। ऑफ़लाइन होते ही यह रुक जाती है, जब तक आप कोई अधूरी डिलीवरी नहीं खोलते।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Pay and withdrawals
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-pay-and-withdrawals',
    title: 'Understand your pay and withdraw it',
    summary: 'The parts of your pay, what is fixed when you claim, what is added at delivery, bonuses and tiers, and how to withdraw your money.',
    category: 'EARNINGS',
    audience: 'RIDER',
    isRequired: false,
    durationMin: 14,
    order: 90,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    translations: {
      hi: {
        title: 'अपनी कमाई समझें और पैसे निकालें',
        summary: 'कमाई के हिस्से, क्लेम पर क्या तय होता है, डिलीवरी पर क्या जुड़ता है, बोनस और टियर, और पैसे कैसे निकालें।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'How the pay for one order adds up',
        body: `## The figure on the order

Every order card in **Orders** shows what you earn, worked out with your own rate, tier and rating. When you claim, the amount is fixed. After that, look at **You earn** on the delivery card on **Home**. That figure counts.

Flavrly sets all amounts and can change them. Do not rely on a figure from a friend or from last month.

## What can be in the amount when you claim

- **Base pay** for the delivery.
- **Distance** from the restaurant to the customer. The first part of the way can be included in the base pay.
- **Time bonuses**, for example at lunch, at dinner, late at night or at the weekend.
- **Surge pay**, when the customer's address is in a busy zone.
- **Rain bonus**, while Flavrly has rain mode on.
- Other parts, such as a fee for cash orders or a bonus for a high rating.

Not every part is always active. There can also be a lowest and a highest pay for one delivery.

## What can be added when you deliver

Some things are known only at the end. If the pay rule includes them, they are added when the delivery is confirmed:

- Waiting at the restaurant, after a set number of minutes.
- Minutes on the road after pickup.
- A trip target for the day or the week.

For a completed delivery, the amount fixed at claim never goes down.`,
        translations: {
          hi: {
            title: 'एक ऑर्डर की कमाई कैसे बनती है',
            body: `## ऑर्डर पर लिखी रकम

**Orders** में हर ऑर्डर कार्ड पर आपकी कमाई दिखती है। इसमें आपका अपना रेट, टियर और रेटिंग लागू होते हैं। क्लेम करने पर रकम तय हो जाती है। उसके बाद **Home** पर डिलीवरी कार्ड में **You earn** देखें। वही रकम मान्य है।

सारी रकमें Flavrly तय करता है और बदल सकता है। दोस्त की बताई या पिछले महीने की रकम पर भरोसा न करें।

## क्लेम करते समय रकम में क्या हो सकता है

- डिलीवरी का **बेस पे**।
- रेस्टोरेंट से ग्राहक तक की **दूरी**। रास्ते का पहला हिस्सा बेस पे में शामिल हो सकता है।
- **समय का बोनस**, जैसे लंच, डिनर, देर रात या वीकेंड पर।
- **सर्ज पे**, जब ग्राहक का पता व्यस्त ज़ोन में हो।
- **बारिश का बोनस**, जब Flavrly ने रेन मोड चालू किया हो।
- दूसरे हिस्से, जैसे कैश ऑर्डर की फ़ीस या अच्छी रेटिंग का बोनस।

हर हिस्सा हमेशा चालू नहीं रहता। एक डिलीवरी की सबसे कम और सबसे ज़्यादा कमाई की सीमा भी हो सकती है।

## डिलीवरी पर क्या जुड़ सकता है

कुछ चीज़ें आखिर में ही पता चलती हैं। अगर पे के नियम में ये शामिल हैं, तो डिलीवरी पक्की होने पर जुड़ती हैं:

- रेस्टोरेंट पर इंतज़ार, तय मिनटों के बाद।
- पिकअप के बाद सड़क पर लगे मिनट।
- दिन या हफ़्ते का ट्रिप टारगेट।

पूरी हुई डिलीवरी में क्लेम पर तय हुई रकम कभी कम नहीं होती।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Cancelled orders and tips',
        body: `## The order is cancelled after pickup

If an order is cancelled after you picked it up, you get cancellation pay. This is a share of the base pay. It replaces the amount you saw at claim.

- In **Earnings**, under **RECENT DELIVERIES**, the order code has **(cancelled)** after it.
- The money counts in your earnings.
- The trip does not count as a delivery, so it does not help you reach a delivery target.

Mark **I've picked up the order** only when you really have the food, and do it straight away. The app uses this step to know that you had the order.

If the order is cancelled before pickup, there is no cancellation pay.

If the delivery fails after pickup, the Flavrly team checks what happened. If it was not your fault, you get the full amount fixed for the order, and the code has **(not delivered)** after it. If it was your fault, there is no pay. You get a message either way.

## Tips

Customers cannot pay a tip through Flavrly today. That is why no tip shows in your earnings.

## Is an amount wrong?

1. Open **Profile**, then **Help & Support**.
2. Tap **Raise a ticket** and choose **Payment**.
3. Write the order code, the amount you see and the amount you expected.
4. Tap **Submit ticket**.`,
        translations: {
          hi: {
            title: 'कैंसल ऑर्डर और टिप',
            body: `## पिकअप के बाद ऑर्डर कैंसल हो

अगर ऑर्डर पिकअप के बाद कैंसल हो, तो आपको कैंसलेशन पे मिलता है। यह बेस पे का एक हिस्सा है। यह क्लेम पर दिखी रकम की जगह लेता है।

- **Earnings** में **RECENT DELIVERIES** के नीचे ऑर्डर कोड के बाद **(cancelled)** लिखा होता है।
- यह पैसा आपकी कमाई में गिना जाता है।
- यह ट्रिप डिलीवरी में नहीं गिनी जाती, इसलिए डिलीवरी टारगेट में नहीं जुड़ती।

**I've picked up the order** तभी दबाएं जब खाना सच में आपके पास हो, और तुरंत दबाएं। ऐप इसी स्टेप से जानता है कि ऑर्डर आपके पास था।

पिकअप से पहले ऑर्डर कैंसल हो, तो कैंसलेशन पे नहीं मिलता।

पिकअप के बाद डिलीवरी फ़ेल हो जाए, तो Flavrly टीम देखती है कि क्या हुआ। गलती आपकी न हो, तो ऑर्डर की तय की गई पूरी रकम मिलती है और कोड के बाद **(not delivered)** लिखा होता है। गलती आपकी हो, तो पैसा नहीं मिलता। दोनों हालत में आपको मैसेज मिलता है।

## टिप

अभी ग्राहक Flavrly से टिप नहीं दे सकते। इसलिए आपकी कमाई में कोई टिप नहीं दिखती।

## रकम गलत लगती है?

1. **Profile** खोलें, फिर **Help & Support** खोलें।
2. **Raise a ticket** दबाएं और **Payment** चुनें।
3. ऑर्डर कोड, दिख रही रकम और जो रकम होनी चाहिए थी, वह लिखें।
4. **Submit ticket** दबाएं।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Incentives, surge, tiers and goals',
        body: `## Incentives

Open **Earnings**, then **Incentives**. Each card shows a delivery target, your progress and the bonus.

![An incentive card with target, progress and bonus](https://flavrly.in/tutorials/rider-b-incentives.webp)

- A daily target counts the deliveries of today. A weekly target counts from Monday.
- When you confirm the delivery that reaches the target, the bonus is added by itself. You do not have to claim it.
- The bonus goes into your **Lifetime earnings** and you can withdraw it. The amount under **TODAY** shows only delivery pay.

## Surge and rain

- A banner such as **1.5× pay live near** an area means that surge pay is on there. It applies when the customer's address is inside the zone at the moment you claim. It raises base and distance pay.
- The rain bonus applies to orders you take while Flavrly has rain mode on.

No bonus is worth a risk. In heavy rain, slow down or stop.

## Your tier

Open **Profile**, then **My Tier**. Your tier depends on your total deliveries and on your rating. You need both.

- **Bronze**: every new rider starts here.
- **Silver**: 50 deliveries and a rating of 4.0. You get 5% extra on surge pay.
- **Gold**: 200 deliveries and a rating of 4.3. You get 12% extra on surge pay.
- **Platinum**: 500 deliveries and a rating of 4.6. You get 20% extra on surge pay.

The extra is a share of the surge part only, not of your whole pay.

## Your goals

**YOUR GOALS** in **Earnings** shows a **Daily goal** and a **Weekly goal** in rupees. They only show your progress. Reaching a goal does not pay a bonus. Bonuses are under **Incentives**.`,
        translations: {
          hi: {
            title: 'इंसेंटिव, सर्ज, टियर और लक्ष्य',
            body: `## इंसेंटिव

**Earnings** खोलें, फिर **Incentives** खोलें। हर कार्ड पर डिलीवरी का टारगेट, आपकी प्रगति और बोनस दिखता है।

![इंसेंटिव कार्ड में टारगेट, प्रगति और बोनस](https://flavrly.in/tutorials/rider-b-incentives.webp)

- दिन का टारगेट आज की डिलीवरी गिनता है। हफ़्ते का टारगेट सोमवार से गिनता है।
- जिस डिलीवरी से टारगेट पूरा हो, उसे पक्का करते ही बोनस अपने आप जुड़ जाता है। आपको मांगना नहीं पड़ता।
- बोनस आपकी **Lifetime earnings** में जाता है और आप उसे निकाल सकते हैं। **TODAY** के नीचे की रकम में सिर्फ़ डिलीवरी की कमाई दिखती है।

## सर्ज और बारिश

- किसी इलाके के लिए **1.5× pay live near** जैसा बैनर दिखे, तो वहां सर्ज पे चालू है। क्लेम के समय ग्राहक का पता उस ज़ोन में हो, तो यह लागू होता है। इससे बेस और दूरी का पे बढ़ता है।
- बारिश का बोनस उन ऑर्डर पर मिलता है जो आप Flavrly का रेन मोड चालू रहते लेते हैं।

कोई बोनस जोखिम के लायक नहीं है। तेज़ बारिश में धीरे चलें या रुक जाएं।

## आपका टियर

**Profile** खोलें, फिर **My Tier** खोलें। टियर आपकी कुल डिलीवरी और रेटिंग पर निर्भर है। दोनों ज़रूरी हैं।

- **Bronze**: हर नया राइडर यहां से शुरू करता है।
- **Silver**: 50 डिलीवरी और 4.0 रेटिंग। सर्ज पे पर 5% ज़्यादा।
- **Gold**: 200 डिलीवरी और 4.3 रेटिंग। सर्ज पे पर 12% ज़्यादा।
- **Platinum**: 500 डिलीवरी और 4.6 रेटिंग। सर्ज पे पर 20% ज़्यादा।

यह बढ़त सिर्फ़ सर्ज वाले हिस्से पर मिलती है, पूरी कमाई पर नहीं।

## आपके लक्ष्य

**Earnings** में **YOUR GOALS** के नीचे रुपये में **Daily goal** और **Weekly goal** दिखते हैं। ये सिर्फ़ आपकी प्रगति दिखाते हैं। लक्ष्य पूरा होने पर बोनस नहीं मिलता। बोनस **Incentives** में हैं।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Withdraw your money',
        body: `## What you can withdraw

**AVAILABLE TO WITHDRAW** is your total earnings, less money already withdrawn or requested, less the cash you still hold from cash orders.

Cash from customers is not your pay. Hand it to the Flavrly team, or to your restaurant if you are a dedicated rider. The held amount becomes free after Flavrly has recorded it. You cannot mark it as handed in yourself.

![The amount you can withdraw is at the top of Payouts](https://flavrly.in/tutorials/rider-b-withdraw.webp)

## Ask for a withdrawal

1. Open **Earnings**, then **Payouts**.
2. Type the amount, or tap **MAX**.
3. Under **Pay to**, type your **UPI ID**.
4. Read the UPI ID once more. Withdrawals go to UPI only.
5. Tap **Request withdrawal**.
6. Check the amount and where it goes. Then tap **Request**.

## Follow the status

Your request is under **PAYOUT HISTORY**.

- **Requested**: Flavrly has your request.
- **Processing**: the team is working on it.
- **Paid**: the money was sent. A reference may be shown.
- **Failed**: the transfer did not work. The amount is back in your balance. Check your details and ask again.

The Flavrly team makes each transfer. **We pay within 3 working days.** Sunday is not a working day. If something looks wrong, raise a **Payment** ticket.`,
        translations: {
          hi: {
            title: 'अपने पैसे निकालें',
            body: `## आप कितना निकाल सकते हैं

**AVAILABLE TO WITHDRAW** का मतलब है आपकी कुल कमाई, उसमें से निकाला हुआ या मांगा हुआ पैसा घटाकर, और कैश ऑर्डर का जो कैश अभी आपके पास है उसे घटाकर।

ग्राहकों से मिला कैश आपकी कमाई नहीं है। उसे Flavrly टीम को दें, या डेडिकेटेड राइडर हों तो अपने रेस्टोरेंट को। Flavrly के दर्ज करने के बाद रुकी हुई रकम खुल जाती है। आप खुद इसे जमा हुआ नहीं दिखा सकते।

![Payouts में सबसे ऊपर वह रकम है जो आप निकाल सकते हैं](https://flavrly.in/tutorials/rider-b-withdraw.webp)

## पैसे निकालने का अनुरोध करें

1. **Earnings** खोलें, फिर **Payouts** खोलें।
2. रकम लिखें या **MAX** दबाएं।
3. **Pay to** के नीचे अपनी **UPI ID** लिखें।
4. UPI ID दोबारा पढ़ें। पैसा सिर्फ़ UPI पर भेजा जाता है।
5. **Request withdrawal** दबाएं।
6. रकम और जहां पैसा जाएगा, वह जांचें। फिर **Request** दबाएं।

## स्टेटस देखें

आपका अनुरोध **PAYOUT HISTORY** के नीचे है।

- **Requested**: अनुरोध Flavrly को मिल गया है।
- **Processing**: टीम इस पर काम कर रही है।
- **Paid**: पैसा भेज दिया गया। रेफ़रेंस नंबर दिख सकता है।
- **Failed**: ट्रांसफ़र नहीं हुआ। रकम आपके बैलेंस में वापस आ गई है। जानकारी जांचें और फिर से अनुरोध करें।

हर ट्रांसफ़र Flavrly टीम करती है। **हम 3 कामकाजी दिनों में पैसा भेजते हैं।** रविवार कामकाजी दिन नहीं है। कुछ गलत लगे, तो **Payment** टिकट बनाएं।`,
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'Which figure counts for the pay of an order you have claimed?',
        options: [
          'The amount a friend got for the same distance',
          'The customer bill',
          'The You earn figure on your delivery card',
          'The Daily goal',
        ],
        correctIndex: 2,
        explanation: 'The amount is fixed when you claim and shows on your delivery card. Flavrly can change its rates, so old figures do not help.',
        translations: {
          hi: {
            prompt: 'क्लेम किए हुए ऑर्डर की कमाई के लिए कौन-सी रकम मान्य है?',
            options: [
              'उतनी ही दूरी पर दोस्त को मिली रकम',
              'ग्राहक का बिल',
              'आपके डिलीवरी कार्ड पर You earn वाली रकम',
              'Daily goal',
            ],
            explanation: 'रकम क्लेम करते ही तय होती है और डिलीवरी कार्ड पर दिखती है। Flavrly रेट बदल सकता है, इसलिए पुरानी रकम काम नहीं आती।',
          },
        },
      },
      {
        prompt: 'Which part can only be added when you deliver?',
        options: ['Pay for waiting at the restaurant', 'Base pay', 'Distance pay', 'Surge pay'],
        correctIndex: 0,
        explanation: 'Waiting is known only later. If the pay rule includes it, it is added at delivery. The other parts are fixed when you claim.',
        translations: {
          hi: {
            prompt: 'कौन-सा हिस्सा सिर्फ़ डिलीवरी पर जुड़ सकता है?',
            options: ['रेस्टोरेंट पर इंतज़ार का पे', 'बेस पे', 'दूरी का पे', 'सर्ज पे'],
            explanation: 'इंतज़ार का समय बाद में ही पता चलता है। अगर नियम में शामिल है, तो डिलीवरी पर जुड़ता है। बाकी हिस्से क्लेम पर तय होते हैं।',
          },
        },
      },
      {
        prompt: 'The customer cancels after you picked up the food. What do you get?',
        options: ['Nothing', 'The full amount you saw at claim', 'Double pay', 'Cancellation pay, shown with (cancelled) after the order code'],
        correctIndex: 3,
        explanation: 'You get a share of the base pay. The trip does not count as a delivery.',
        translations: {
          hi: {
            prompt: 'खाना पिकअप करने के बाद ग्राहक ऑर्डर कैंसल कर देता है। आपको क्या मिलता है?',
            options: ['कुछ नहीं', 'क्लेम पर दिखी पूरी रकम', 'दोगुना पे', 'कैंसलेशन पे, ऑर्डर कोड के बाद (cancelled) के साथ'],
            explanation: 'आपको बेस पे का एक हिस्सा मिलता है। यह ट्रिप डिलीवरी में नहीं गिनी जाती।',
          },
        },
      },
      {
        prompt: 'Why can the amount you can withdraw be lower than your total earnings?',
        options: [
          'The app takes a fee each day',
          'Earlier withdrawals and the cash you still hold are taken off',
          'The Weekly goal is taken off',
        ],
        correctIndex: 1,
        explanation: 'Withdrawals already made or requested and cash not yet settled are taken off. Hand in the cash to free that part.',
        translations: {
          hi: {
            prompt: 'निकालने वाली रकम कुल कमाई से कम क्यों हो सकती है?',
            options: [
              'ऐप हर दिन फ़ीस लेता है',
              'पहले निकाला पैसा और आपके पास मौजूद कैश घटाया जाता है',
              'Weekly goal घटाया जाता है',
            ],
            explanation: 'निकाला या मांगा हुआ पैसा और जो कैश अभी जमा दर्ज नहीं हुआ, वह घटता है। कैश जमा करें, ताकि वह हिस्सा खुल जाए।',
          },
        },
      },
      {
        prompt: 'Your withdrawal shows Failed. What does it mean?',
        options: [
          'The money is lost',
          'Your account is closed',
          'The amount is back in your balance. Check your details and ask again',
          'The money will come tomorrow',
        ],
        correctIndex: 2,
        explanation: 'A failed transfer goes back to your balance. Check the UPI ID before you send a new request.',
        translations: {
          hi: {
            prompt: 'आपके withdrawal पर Failed दिखता है। इसका क्या मतलब है?',
            options: [
              'पैसा डूब गया',
              'आपका अकाउंट बंद हो गया',
              'रकम बैलेंस में वापस आ गई है। जानकारी जांचें और फिर अनुरोध करें',
              'पैसा कल आ जाएगा',
            ],
            explanation: 'असफल ट्रांसफ़र की रकम बैलेंस में वापस आती है। नया अनुरोध भेजने से पहले UPI ID जांचें।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Shifts, breaks and preferences
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-shifts-breaks-preferences',
    title: 'Shifts, breaks and delivery preferences',
    summary: 'Book and work your shifts, take breaks the right way, choose which orders reach you, and use second orders and the demand map.',
    category: 'APP_GUIDE',
    audience: 'RIDER',
    isRequired: false,
    durationMin: 12,
    order: 100,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    translations: {
      hi: {
        title: 'शिफ़्ट, ब्रेक और डिलीवरी की पसंद',
        summary: 'शिफ़्ट बुक करें और चलाएं, सही तरीके से ब्रेक लें, तय करें कि कौन-से ऑर्डर आएं, और दूसरा ऑर्डर व डिमांड मैप इस्तेमाल करें।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'Book, start and finish a shift',
        body: `## A shift is a plan

A shift tells Flavrly when you want to work. It does not put you online. You can also ride without a shift.

## Book a shift

1. Open **Home**, then **Shifts**. You can also open **Profile**, then **My Shifts**.
2. Scroll down to **Book a slot**.
3. Choose a day. You can book for today and the next six days.
4. Choose a **Start time** and an **End time** between 08:00 and 22:00.
5. Add a **Preferred zone (optional)** if you like.
6. Tap **Book this slot**.

![Choose the day and the start time](https://flavrly.in/tutorials/rider-b-shift-start.webp)

The shift shows as **Booked**. The app refuses a shift that overlaps another one.

## Work the shift

1. When you begin, tap **Start shift**. The status changes to **In progress**.
2. Go to **Home** and switch yourself online.
3. When you finish, tap **Complete shift**. Then go offline on **Home**.

If you do not start within 30 minutes of the start time, the shift is marked **Missed**.

## Cancel a shift

1. Tap **Cancel** on the shift.
2. Tap **Cancel shift** to confirm, or **Keep it**.

Cancel as early as you can, so that the team can plan.`,
        translations: {
          hi: {
            title: 'शिफ़्ट बुक करें, शुरू करें और पूरी करें',
            body: `## शिफ़्ट एक योजना है

शिफ़्ट से Flavrly को पता चलता है कि आप कब काम करना चाहते हैं। इससे आप ऑनलाइन नहीं होते। शिफ़्ट के बिना भी आप काम कर सकते हैं।

## शिफ़्ट बुक करें

1. **Home** खोलें, फिर **Shifts** खोलें। या **Profile** खोलें, फिर **My Shifts** खोलें।
2. नीचे **Book a slot** तक जाएं।
3. दिन चुनें। आप आज और अगले छह दिन के लिए बुक कर सकते हैं।
4. 08:00 से 22:00 के बीच **Start time** और **End time** चुनें।
5. चाहें तो **Preferred zone (optional)** लिखें।
6. **Book this slot** दबाएं।

![दिन और शुरू होने का समय चुनें](https://flavrly.in/tutorials/rider-b-shift-start.webp)

शिफ़्ट पर **Booked** दिखता है। दूसरी शिफ़्ट से टकराने वाली शिफ़्ट ऐप नहीं लेता।

## शिफ़्ट में काम करें

1. शुरू करते समय **Start shift** दबाएं। स्टेटस **In progress** हो जाता है।
2. **Home** पर जाएं और खुद को ऑनलाइन करें।
3. काम खत्म होने पर **Complete shift** दबाएं। फिर **Home** पर ऑफ़लाइन हो जाएं।

अगर आप शुरू होने के समय से 30 मिनट के अंदर शुरू न करें, तो शिफ़्ट **Missed** हो जाती है।

## शिफ़्ट कैंसल करें

1. शिफ़्ट पर **Cancel** दबाएं।
2. पक्का करने के लिए **Cancel shift** दबाएं, या **Keep it** दबाएं।

जितना जल्दी हो सके कैंसल करें, ताकि टीम योजना बना सके।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'What happens during a break',
        body: `## Take a break

1. On **Home**, tap **Take a break**.
2. Choose **15 min**, **30 min** or **60 min**.
3. The card says **On a break** and shows the time left.
4. To finish early, tap **End break now**.

## The rules of a break

- You get no new orders.
- The list in **Orders** is empty, and you cannot claim.
- You get no offers for a second order.
- An order you already have stays yours. Finish it first, then rest.
- When the time is up, new orders start again by themselves.

## Break or offline?

- Use a break for food, water, fuel or a short rest.
- Go offline when you finish for the day. If you only take a break, new orders come again when it ends.

An empty **Orders** list does not always mean that there is no work. Check if you are still on a break.`,
        translations: {
          hi: {
            title: 'ब्रेक के दौरान क्या होता है',
            body: `## ब्रेक लें

1. **Home** पर **Take a break** दबाएं।
2. **15 min**, **30 min** या **60 min** चुनें।
3. कार्ड पर **On a break** और बचा हुआ समय दिखता है।
4. जल्दी खत्म करने के लिए **End break now** दबाएं।

## ब्रेक के नियम

- नए ऑर्डर नहीं आते।
- **Orders** की सूची खाली रहती है और आप क्लेम नहीं कर सकते।
- दूसरे ऑर्डर का ऑफ़र नहीं आता।
- जो ऑर्डर पहले से आपके पास है, वह आपका ही रहता है। पहले उसे पूरा करें, फिर आराम करें।
- समय पूरा होने पर नए ऑर्डर अपने आप शुरू हो जाते हैं।

## ब्रेक या ऑफ़लाइन?

- खाने, पानी, पेट्रोल या थोड़े आराम के लिए ब्रेक लें।
- दिन का काम खत्म हो, तो ऑफ़लाइन हो जाएं। सिर्फ़ ब्रेक लेंगे, तो ब्रेक खत्म होने पर नए ऑर्डर फिर आएंगे।

**Orders** की खाली सूची का मतलब हमेशा यह नहीं कि काम नहीं है। देखें कि आप अभी ब्रेक पर तो नहीं हैं।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Choose which orders reach you',
        body: `## Open your preferences

Open **Profile**, then **Delivery Preferences**. Every change is saved by itself.

![Notify radius: choose how far away new orders may be](https://flavrly.in/tutorials/rider-b-preferences.webp)

### Auto-accept orders

An order that Flavrly or the restaurant gives to you is accepted at once. You do not have to tap accept. This does not claim orders from the list. You still do that yourself.

Switch it on only if you are ready to take every order given to you.

### Max batch size

This is how many orders you carry on one trip, from 1 to 3. With 1 you get no offers for a second order. Flavrly also has its own limit on active deliveries.

### Notify radius

You are notified only about new orders from restaurants within this distance: 2, 3, 5, 8 or 12 km. The **Orders** list can still show orders that are further away.

### Preferred zones

Type an area, a city or a PIN code and tap **Add**. Matching orders come first in your list. Other orders still appear. Tap a zone to remove it.

## Too few orders?

1. Check that you are online and not on a break.
2. Choose a larger **Notify radius**.
3. Look at the **Demand Map**.`,
        translations: {
          hi: {
            title: 'तय करें कि कौन-से ऑर्डर आएं',
            body: `## अपनी पसंद खोलें

**Profile** खोलें, फिर **Delivery Preferences** खोलें। हर बदलाव अपने आप सेव होता है।

![Notify radius: चुनें कि नए ऑर्डर कितनी दूर के हों](https://flavrly.in/tutorials/rider-b-preferences.webp)

### Auto-accept orders

Flavrly या रेस्टोरेंट आपको जो ऑर्डर देता है, वह तुरंत स्वीकार हो जाता है। आपको accept नहीं दबाना पड़ता। इससे सूची के ऑर्डर क्लेम नहीं होते। वह आपको खुद करना है।

इसे तभी चालू करें जब आप दिया गया हर ऑर्डर लेने को तैयार हों।

### Max batch size

एक ट्रिप पर आप कितने ऑर्डर लेंगे, 1 से 3 तक। 1 चुनने पर दूसरे ऑर्डर का ऑफ़र नहीं आता। एक साथ चल रही डिलीवरी की Flavrly की अपनी सीमा भी है।

### Notify radius

आपको सिर्फ़ इतनी दूरी तक के रेस्टोरेंट के नए ऑर्डर की सूचना मिलती है: 2, 3, 5, 8 या 12 km। **Orders** की सूची में इससे दूर के ऑर्डर भी दिख सकते हैं।

### Preferred zones

इलाका, शहर या PIN कोड लिखें और **Add** दबाएं। मेल खाने वाले ऑर्डर सूची में पहले आते हैं। बाकी ऑर्डर भी दिखते हैं। ज़ोन हटाने के लिए उस पर दबाएं।

## ऑर्डर कम आ रहे हैं?

1. देखें कि आप ऑनलाइन हैं और ब्रेक पर नहीं हैं।
2. बड़ा **Notify radius** चुनें।
3. **Demand Map** देखें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Second orders and the demand map',
        body: `## An offer for a second order

When you are on a delivery and many orders are waiting, the app may show a **Quick batch offer**. You cannot ask for one.

Check three things:

- **EXTRA EARNINGS**: this comes on top of the normal pay for that order.
- The **detour**: how many more kilometres you ride.
- The minutes **to pickup**.

You have about 15 seconds. Tap **Accept** or **Decline**. If the time runs out, the offer is declined for you. The same offer can go to other riders, and the first to accept gets it.

Never answer while you ride. Letting an offer pass is better than an accident.

### With two orders in the bag

- Each order has its own steps and its own delivery code.
- **Home** shows one delivery at a time. The other appears when the first is finished.
- Check the order code before you hand over a bag.

## Find a busy area

Open **Home**, then **Demand Map**. It shows restaurants where ready orders are waiting for a rider.

- **High**: 6 or more open orders.
- **Medium**: 3 to 5.
- **Low**: 1 or 2.

Pull the screen down to refresh it. The map shows what is open now. Another rider can claim those orders before you arrive.

## Find a place someone sent you

Copy the address or map link. Paste it into the box above the map, check the pin, and tap **Navigate**. The same box is on the delivery screen. Stop riding before you use it.`,
        translations: {
          hi: {
            title: 'दूसरा ऑर्डर और डिमांड मैप',
            body: `## दूसरे ऑर्डर का ऑफ़र

जब आप डिलीवरी पर हों और बहुत से ऑर्डर इंतज़ार में हों, तो ऐप **Quick batch offer** दिखा सकता है। आप इसे मांग नहीं सकते।

तीन चीज़ें देखें:

- **EXTRA EARNINGS**: यह उस ऑर्डर के सामान्य पे के ऊपर मिलता है।
- **detour**: आपको कितने किलोमीटर ज़्यादा चलना होगा।
- **to pickup**: पिकअप तक कितने मिनट हैं।

आपके पास करीब 15 सेकंड होते हैं। **Accept** या **Decline** दबाएं। समय निकल जाए, तो ऑफ़र अपने आप मना हो जाता है। यही ऑफ़र दूसरे राइडर को भी जा सकता है, और जो पहले स्वीकार करे उसे मिलता है।

गाड़ी चलाते हुए कभी जवाब न दें। ऑफ़र छूटना एक्सीडेंट से बेहतर है।

### जब बैग में दो ऑर्डर हों

- हर ऑर्डर के अपने स्टेप और अपना डिलीवरी कोड होता है।
- **Home** एक बार में एक डिलीवरी दिखाता है। पहली पूरी होने पर दूसरी दिखती है।
- पैकेट देने से पहले ऑर्डर कोड जांचें।

## व्यस्त इलाका ढूंढें

**Home** खोलें, फिर **Demand Map** खोलें। यहां वे रेस्टोरेंट दिखते हैं जहां तैयार ऑर्डर राइडर का इंतज़ार कर रहे हैं।

- **High**: 6 या ज़्यादा खुले ऑर्डर।
- **Medium**: 3 से 5।
- **Low**: 1 या 2।

ताज़ा जानकारी के लिए स्क्रीन को नीचे खींचें। मैप अभी के खुले ऑर्डर दिखाता है। आपके पहुंचने से पहले कोई और राइडर उन्हें क्लेम कर सकता है।

## किसी की भेजी हुई जगह ढूंढें

पता या मैप लिंक कॉपी करें। उसे मैप के ऊपर वाले बॉक्स में पेस्ट करें, पिन जांचें और **Navigate** दबाएं। यही बॉक्स डिलीवरी स्क्रीन पर भी है। इसे इस्तेमाल करने से पहले गाड़ी रोक लें।`,
          },
        },
      },
      {
        kind: 'CHECKLIST',
        title: 'Plan a good working day',
        body: 'Use this list on a working day.',
        checklistItems: [
          'My shift is booked for the right day and time',
          'I tap Start shift and then go online on Home',
          'My notify radius and zones fit the area where I ride',
          'Max batch size is a number of orders I can carry safely',
          'I take a real break when I am tired',
          'At the end I tap Complete shift and go offline',
        ],
        translations: {
          hi: {
            title: 'अच्छे कामकाजी दिन की योजना',
            body: 'काम वाले दिन इस सूची का इस्तेमाल करें।',
            checklistItems: [
              'मेरी शिफ़्ट सही दिन और समय के लिए बुक है',
              'मैं Start shift दबाकर फिर Home पर ऑनलाइन जाऊंगा/जाऊंगी',
              'मेरा notify radius और ज़ोन मेरे काम के इलाके के हिसाब से हैं',
              'Max batch size उतने ऑर्डर का है जितने मैं सुरक्षित ले जा सकूं',
              'थकान होने पर मैं सच में ब्रेक लूंगा/लूंगी',
              'आखिर में मैं Complete shift दबाकर ऑफ़लाइन हो जाऊंगा/जाऊंगी',
            ],
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'You tapped Start shift, but no orders come. What did you probably forget?',
        options: ['To switch yourself online on Home', 'To book a second shift', 'To open the Earnings tab', 'To change your photo'],
        correctIndex: 0,
        explanation: 'A shift does not put you online. Use the switch on Home as well.',
        translations: {
          hi: {
            prompt: 'आपने Start shift दबाया, लेकिन ऑर्डर नहीं आ रहे। शायद आप क्या भूल गए?',
            options: ['Home पर खुद को ऑनलाइन करना', 'दूसरी शिफ़्ट बुक करना', 'Earnings टैब खोलना', 'अपनी फ़ोटो बदलना'],
            explanation: 'शिफ़्ट से आप ऑनलाइन नहीं होते। Home का स्विच भी चालू करें।',
          },
        },
      },
      {
        prompt: 'When is a booked shift marked Missed?',
        options: [
          'When you take a break',
          'When you get no orders',
          'When you do not start it within 30 minutes of its start time',
        ],
        correctIndex: 2,
        explanation: 'Tap Start shift in time. If you cannot come, cancel the shift early.',
        translations: {
          hi: {
            prompt: 'बुक की हुई शिफ़्ट कब Missed होती है?',
            options: [
              'जब आप ब्रेक लेते हैं',
              'जब ऑर्डर नहीं मिलते',
              'जब आप शुरू होने के समय से 30 मिनट के अंदर शुरू नहीं करते',
            ],
            explanation: 'समय पर Start shift दबाएं। न आ सकें, तो शिफ़्ट जल्दी कैंसल करें।',
          },
        },
      },
      {
        prompt: 'What happens to an order you already have when you start a break?',
        options: ['It is cancelled', 'It goes to another rider', 'The restaurant delivers it', 'It stays with you and you must finish it'],
        correctIndex: 3,
        explanation: 'A break stops new orders only. Finish the current delivery first.',
        translations: {
          hi: {
            prompt: 'ब्रेक शुरू करने पर उस ऑर्डर का क्या होता है जो पहले से आपके पास है?',
            options: ['वह कैंसल हो जाता है', 'वह दूसरे राइडर को चला जाता है', 'रेस्टोरेंट उसे पहुंचाता है', 'वह आपके पास रहता है और उसे पूरा करना है'],
            explanation: 'ब्रेक सिर्फ़ नए ऑर्डर रोकता है। पहले मौजूदा डिलीवरी पूरी करें।',
          },
        },
      },
      {
        prompt: 'You do not want offers for a second order. Which setting do you change?',
        options: ['Set Notify radius to 12 km', 'Set Max batch size to 1', 'Switch on Auto-accept orders', 'Add a preferred zone'],
        correctIndex: 1,
        explanation: 'With a Max batch size of 1 you carry one order at a time and get no batch offers.',
        translations: {
          hi: {
            prompt: 'आपको दूसरे ऑर्डर का ऑफ़र नहीं चाहिए। कौन-सी सेटिंग बदलेंगे?',
            options: ['Notify radius को 12 km करें', 'Max batch size को 1 करें', 'Auto-accept orders चालू करें', 'पसंदीदा ज़ोन जोड़ें'],
            explanation: 'Max batch size 1 होने पर आप एक बार में एक ऑर्डर ले जाते हैं और बैच ऑफ़र नहीं आते।',
          },
        },
      },
      {
        prompt: 'What does the Demand Map show?',
        options: ['Restaurants where ready orders are waiting now', 'Orders already reserved for you', 'Where other riders live'],
        correctIndex: 0,
        explanation: 'It shows open orders at this moment. They are not reserved, so another rider can claim them.',
        translations: {
          hi: {
            prompt: 'Demand Map क्या दिखाता है?',
            options: ['वे रेस्टोरेंट जहां अभी तैयार ऑर्डर इंतज़ार में हैं', 'आपके लिए रखे हुए ऑर्डर', 'दूसरे राइडर कहां रहते हैं'],
            explanation: 'यह इस समय के खुले ऑर्डर दिखाता है। वे आपके लिए रखे नहीं होते, इसलिए कोई और राइडर उन्हें क्लेम कर सकता है।',
          },
        },
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Safety Centre
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rider-safety-centre',
    title: 'The Safety Centre: get help fast',
    summary: 'What SOS does and does not do, emergency contacts, sharing your live trip, incident reports, support chat and a lost phone.',
    category: 'SAFETY',
    audience: 'RIDER',
    isRequired: false,
    durationMin: 12,
    order: 105,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    translations: {
      hi: {
        title: 'Safety Centre: जल्दी मदद पाएं',
        summary: 'SOS क्या करता है और क्या नहीं, इमरजेंसी कॉन्टैक्ट, लाइव ट्रिप शेयर करना, घटना की रिपोर्ट, सपोर्ट चैट और खोया हुआ फ़ोन।',
      },
    },
    lessons: [
      {
        kind: 'TEXT',
        title: 'In danger: 112 first, then SOS',
        body: `## Call 112 first

If you or someone else is in danger, call **112**. SOS in the app is extra help. It does not replace 112.

Open **Home**, then **Safety**. You can also open **Profile**, then **Safety Centre**. Both buttons are at the top.

![SOS and Call 112 in the Safety Centre](https://flavrly.in/tutorials/rider-b-sos.webp)

## Send an SOS

1. Tap **Call 112** if you are in danger.
2. Tap the red button **SOS — Emergency**.
3. Tap **Trigger SOS**.
4. Read the red card **SOS ACTIVE**.

## Read what the card says

The app tries to alert the Flavrly team and to text your emergency contacts. It cannot promise that somebody was reached. The card tells you the truth:

- An alert was sent, but nobody has confirmed it yet.
- A Flavrly team member has seen your SOS.
- The team could **not** be reached, or your contacts could **not** be texted. Call them yourself.

If the app says **Could not send SOS**, nobody was alerted. Call 112.

## When you are safe

Tap **Mark safe / resolve**, then **I'm safe**. This closes the alert. Do not close it while you still need help.

Do not send an SOS as a test.`,
        translations: {
          hi: {
            title: 'ख़तरे में: पहले 112, फिर SOS',
            body: `## पहले 112 पर कॉल करें

आप या कोई और ख़तरे में हो, तो **112** पर कॉल करें। ऐप का SOS अतिरिक्त मदद है। यह 112 की जगह नहीं लेता।

**Home** खोलें, फिर **Safety** खोलें। या **Profile** खोलें, फिर **Safety Centre** खोलें। दोनों बटन सबसे ऊपर हैं।

![Safety Centre में SOS और Call 112](https://flavrly.in/tutorials/rider-b-sos.webp)

## SOS भेजें

1. ख़तरे में हों, तो **Call 112** दबाएं।
2. लाल बटन **SOS — Emergency** दबाएं।
3. **Trigger SOS** दबाएं।
4. लाल कार्ड **SOS ACTIVE** पढ़ें।

## कार्ड पर क्या लिखा है, पढ़ें

ऐप Flavrly टीम को अलर्ट करने और आपके इमरजेंसी कॉन्टैक्ट को मैसेज भेजने की कोशिश करता है। वह यह वादा नहीं कर सकता कि कोई मिल ही गया। कार्ड सही स्थिति बताता है:

- अलर्ट भेजा गया, लेकिन अभी किसी ने पुष्टि नहीं की।
- Flavrly टीम के किसी सदस्य ने आपका SOS देख लिया है।
- टीम तक अलर्ट **नहीं** पहुंचा, या कॉन्टैक्ट को मैसेज **नहीं** गया। उन्हें खुद कॉल करें।

अगर ऐप **Could not send SOS** दिखाए, तो किसी को अलर्ट नहीं गया। 112 पर कॉल करें।

## जब आप सुरक्षित हों

**Mark safe / resolve** दबाएं, फिर **I'm safe** दबाएं। इससे अलर्ट बंद हो जाता है। जब तक मदद चाहिए, इसे बंद न करें।

जांचने के लिए SOS न भेजें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Emergency contacts and your live trip',
        body: `## Add an emergency contact

1. In the **Safety Centre**, tap **Emergency Contacts**.
2. Type the name and the phone number. The relationship is optional.
3. Switch on **Set as primary contact** for your most important person.
4. Tap **Add contact**.

You can save up to five people. Tell them that they are your emergency contacts and that they may get a text from Flavrly. When a number changes, tap the pencil and correct it.

## Let your family follow you

1. In the **Safety Centre**, tap **Share my live trip**.
2. Choose an app and a person, and send the message.

The person opens the link in a browser. They do not need the Flavrly app. They see your first name and your last known location on a map. They never see the customer's name or address.

### Good to know

- The link works for 4 hours. After that, send a new one.
- A new link switches the old one off.
- Stay online, so that your location stays fresh.
- Send the link only to people you trust. Anyone who has it can open it.
- Sharing a link does not call for help. In danger, use 112 and SOS.`,
        translations: {
          hi: {
            title: 'इमरजेंसी कॉन्टैक्ट और लाइव ट्रिप',
            body: `## इमरजेंसी कॉन्टैक्ट जोड़ें

1. **Safety Centre** में **Emergency Contacts** दबाएं।
2. नाम और फ़ोन नंबर लिखें। रिश्ता लिखना ज़रूरी नहीं है।
3. सबसे ज़रूरी व्यक्ति के लिए **Set as primary contact** चालू करें।
4. **Add contact** दबाएं।

आप पांच लोगों तक सेव कर सकते हैं। उन्हें बताएं कि वे आपके इमरजेंसी कॉन्टैक्ट हैं और उन्हें Flavrly से मैसेज आ सकता है। नंबर बदले, तो पेंसिल दबाकर ठीक करें।

## परिवार को अपनी लोकेशन दिखाएं

1. **Safety Centre** में **Share my live trip** दबाएं।
2. ऐप और व्यक्ति चुनें, और मैसेज भेजें।

वह व्यक्ति लिंक ब्राउज़र में खोलता है। उसे Flavrly ऐप नहीं चाहिए। उसे मैप पर आपका पहला नाम और आखिरी लोकेशन दिखती है। ग्राहक का नाम या पता कभी नहीं दिखता।

### यह भी जानें

- लिंक 4 घंटे चलता है। उसके बाद नया भेजें।
- नया लिंक बनाने पर पुराना बंद हो जाता है।
- ऑनलाइन रहें, ताकि लोकेशन ताज़ा रहे।
- लिंक सिर्फ़ भरोसे वाले लोगों को भेजें। जिसके पास लिंक है, वह उसे खोल सकता है।
- लिंक शेयर करने से मदद नहीं बुलाई जाती। ख़तरे में 112 और SOS का इस्तेमाल करें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Report an incident or ask support',
        body: `## Report an incident

Use this after an accident, a breakdown, a theft, harassment, an unsafe place or a dispute. First get to a safe place.

1. In the **Safety Centre**, tap **Report an Incident**.
2. Choose what happened.
3. Describe it in one or two sentences. Say what happened, where, and who was involved.
4. Tap **Add a photo** if you have one.
5. Tap **Submit report**, then **Submit report** again.

![Choose what happened](https://flavrly.in/tutorials/rider-b-incident.webp)

Your location is added if the app may use it. Read the message **Report saved**. It says if the team could not be alerted. In that case, contact support too.

Under **MY PAST REPORTS** you see the status and any answer from the safety team.

## Which help for which problem?

- **Danger**: call 112, then send an SOS.
- **Something happened on the road**: report an incident.
- **A question now**: open **Profile**, then **Messages**, then **Platform Support**. Dedicated riders can also write to **My Restaurant**.
- **A problem to follow until it is solved**, such as pay or documents: open **Profile**, then **Help & Support**, and tap **Raise a ticket**.

Messages are read by people, so an answer can take time. Never wait for a chat answer in an emergency.`,
        translations: {
          hi: {
            title: 'घटना की रिपोर्ट करें या सपोर्ट से पूछें',
            body: `## घटना की रिपोर्ट करें

एक्सीडेंट, गाड़ी खराब होने, चोरी, बदसलूकी, असुरक्षित जगह या झगड़े के बाद इसका इस्तेमाल करें। पहले सुरक्षित जगह पहुंचें।

1. **Safety Centre** में **Report an Incident** दबाएं।
2. चुनें कि क्या हुआ।
3. एक-दो वाक्य में बताएं। क्या हुआ, कहां हुआ और कौन शामिल था, यह लिखें।
4. फ़ोटो हो, तो **Add a photo** दबाएं।
5. **Submit report** दबाएं, फिर दोबारा **Submit report** दबाएं।

![चुनें कि क्या हुआ](https://flavrly.in/tutorials/rider-b-incident.webp)

अगर ऐप को लोकेशन की अनुमति है, तो आपकी लोकेशन जुड़ जाती है। **Report saved** वाला मैसेज पढ़ें। टीम को अलर्ट न जा सका हो, तो उसमें लिखा होता है। ऐसे में सपोर्ट से भी संपर्क करें।

**MY PAST REPORTS** के नीचे स्टेटस और सेफ़्टी टीम का जवाब दिखता है।

## किस परेशानी में कौन-सी मदद?

- **ख़तरा**: 112 पर कॉल करें, फिर SOS भेजें।
- **सड़क पर कुछ हुआ**: घटना की रिपोर्ट करें।
- **अभी कोई सवाल है**: **Profile** खोलें, फिर **Messages**, फिर **Platform Support** खोलें। Dedicated राइडर **My Restaurant** को भी लिख सकते हैं।
- **ऐसी परेशानी जिसे हल होने तक देखना है**, जैसे कमाई या दस्तावेज़: **Profile** खोलें, फिर **Help & Support** खोलें और **Raise a ticket** दबाएं।

मैसेज लोग पढ़ते हैं, इसलिए जवाब में समय लग सकता है। इमरजेंसी में चैट के जवाब का इंतज़ार कभी न करें।`,
          },
        },
      },
      {
        kind: 'TEXT',
        title: 'Lost, stolen or new phone',
        body: `## Your phone is lost or stolen

1. Open flavrly.in/contact on any other phone and choose **Riding with us**. You do not need to sign in. Write your registered number and ask Flavrly to sign you out everywhere.
2. If you were on a delivery, say so and give the order code if you know it.
3. Ask your mobile company to block the SIM and give you a new one with the same number. Your sign-in code goes to that number.
4. Install the app on another phone from flavrly.in/rider-app and sign in.

When you sign in to the app on another phone, the app on the old phone is signed out. The web portal at flavrly.in/rider is a separate sign-in. If it was open on the lost phone, tell the Flavrly team.

## A new phone

1. Install the app on the new phone.
2. Sign in with the same number.
3. Allow location all the time and notifications again.

Your earnings, shifts and documents are in your account, not on the phone. You do not lose them.

## Protect your phone now

- Set a screen lock.
- Write down your most important phone numbers on paper.
- Never give your sign-in code to anyone, even if they say they are from Flavrly.`,
        translations: {
          hi: {
            title: 'खोया, चोरी हुआ या नया फ़ोन',
            body: `## फ़ोन खो गया या चोरी हो गया

1. किसी भी दूसरे फ़ोन पर flavrly.in/contact खोलें और **Riding with us** चुनें। साइन इन करने की ज़रूरत नहीं है। अपना रजिस्टर्ड नंबर लिखें और Flavrly से कहें कि आपको हर जगह से साइन आउट कर दे।
2. अगर आप डिलीवरी पर थे, तो यह बताएं और ऑर्डर कोड याद हो तो वह भी दें।
3. मोबाइल कंपनी से सिम बंद करवाएं और उसी नंबर की नई सिम लें। साइन-इन कोड उसी नंबर पर आता है।
4. दूसरे फ़ोन पर flavrly.in/rider-app से ऐप इंस्टॉल करें और साइन इन करें।

दूसरे फ़ोन पर ऐप में साइन इन करने से पुराने फ़ोन का ऐप साइन आउट हो जाता है। flavrly.in/rider का वेब पोर्टल अलग साइन-इन है। अगर वह खोए हुए फ़ोन पर खुला था, तो Flavrly टीम को बताएं।

## नया फ़ोन

1. नए फ़ोन पर ऐप इंस्टॉल करें।
2. उसी नंबर से साइन इन करें।
3. लोकेशन को फिर से हर समय की अनुमति दें और नोटिफ़िकेशन चालू करें।

आपकी कमाई, शिफ़्ट और दस्तावेज़ अकाउंट में हैं, फ़ोन में नहीं। वे नहीं खोते।

## फ़ोन को अभी सुरक्षित करें

- स्क्रीन लॉक लगाएं।
- सबसे ज़रूरी फ़ोन नंबर कागज़ पर लिख लें।
- साइन-इन कोड कभी किसी को न दें, चाहे वह खुद को Flavrly का बताए।`,
          },
        },
      },
      {
        kind: 'CHECKLIST',
        title: 'Set up your safety today',
        body: 'Do this once now. Check it again every month.',
        checklistItems: [
          'I know where the Safety Centre is on Home and in Profile',
          'I know that 112 comes first and SOS second',
          'I saved at least one emergency contact with the right number',
          'My contacts know that they may get a text from Flavrly',
          'I know how to share my live trip before a late ride',
          'My phone has a screen lock and is charged before I ride',
          'My most important numbers are written on paper',
        ],
        translations: {
          hi: {
            title: 'आज ही अपनी सुरक्षा की तैयारी करें',
            body: 'इसे अभी एक बार करें। हर महीने फिर जांचें।',
            checklistItems: [
              'मुझे पता है कि Safety Centre Home पर और Profile में कहां है',
              'मुझे पता है कि पहले 112 और फिर SOS',
              'मैंने सही नंबर के साथ कम से कम एक इमरजेंसी कॉन्टैक्ट सेव किया है',
              'मेरे कॉन्टैक्ट जानते हैं कि उन्हें Flavrly से मैसेज आ सकता है',
              'मुझे पता है कि देर रात की राइड से पहले लाइव ट्रिप कैसे शेयर करें',
              'मेरे फ़ोन में स्क्रीन लॉक है और राइड से पहले वह चार्ज रहता है',
              'मेरे सबसे ज़रूरी नंबर कागज़ पर लिखे हैं',
            ],
          },
        },
      },
    ],
    questions: [
      {
        prompt: 'You are in danger. What do you do first?',
        options: ['Write to Platform Support', 'Report an incident', 'Raise a ticket', 'Call 112'],
        correctIndex: 3,
        explanation: 'Call 112 first. SOS in the app is extra help and does not replace 112.',
        translations: {
          hi: {
            prompt: 'आप ख़तरे में हैं। सबसे पहले क्या करेंगे?',
            options: ['Platform Support को लिखेंगे', 'घटना की रिपोर्ट करेंगे', 'टिकट बनाएंगे', '112 पर कॉल करेंगे'],
            explanation: 'पहले 112 पर कॉल करें। ऐप का SOS अतिरिक्त मदद है और 112 की जगह नहीं लेता।',
          },
        },
      },
      {
        prompt: 'The SOS card says your contacts could NOT be texted. What do you do?',
        options: ['Close the SOS', 'Call them yourself, and call 112 if you are in danger', 'Wait until the app tries again'],
        correctIndex: 1,
        explanation: 'The card tells you who was not reached. Do not wait. Call these people yourself.',
        translations: {
          hi: {
            prompt: 'SOS कार्ड कहता है कि आपके कॉन्टैक्ट को मैसेज नहीं (NOT) गया। आप क्या करेंगे?',
            options: ['SOS बंद करेंगे', 'उन्हें खुद कॉल करेंगे, और ख़तरे में हों तो 112 पर कॉल करेंगे', 'ऐप के दोबारा कोशिश करने का इंतज़ार करेंगे'],
            explanation: 'कार्ड बताता है कि किससे संपर्क नहीं हुआ। इंतज़ार न करें। उन लोगों को खुद कॉल करें।',
          },
        },
      },
      {
        prompt: 'How long does a live trip link work at most?',
        options: ['4 hours', '24 hours', 'One week', 'Until you change your phone'],
        correctIndex: 0,
        explanation: 'The link stops after 4 hours. A new link also switches the old one off.',
        translations: {
          hi: {
            prompt: 'लाइव ट्रिप का लिंक ज़्यादा से ज़्यादा कितनी देर चलता है?',
            options: ['4 घंटे', '24 घंटे', 'एक हफ़्ता', 'जब तक आप फ़ोन न बदलें'],
            explanation: 'लिंक 4 घंटे बाद बंद हो जाता है। नया लिंक बनाने पर भी पुराना बंद हो जाता है।',
          },
        },
      },
      {
        prompt: 'Your bike was hit, and you are now safe at the roadside. Where do you record it?',
        options: ['In Delivery Preferences', 'In Customer Feedback', 'In Report an Incident, as Accident', 'In Incentives'],
        correctIndex: 2,
        explanation: 'Report an Incident saves what happened, with your photo and your location if the app may use it.',
        translations: {
          hi: {
            prompt: 'आपकी बाइक को टक्कर लगी और अब आप सड़क किनारे सुरक्षित हैं। इसे कहां दर्ज करेंगे?',
            options: ['Delivery Preferences में', 'Customer Feedback में', 'Report an Incident में, Accident चुनकर', 'Incentives में'],
            explanation: 'Report an Incident में घटना, आपकी फ़ोटो और अनुमति हो तो लोकेशन दर्ज होती है।',
          },
        },
      },
      {
        prompt: 'Your phone is stolen. What protects your account?',
        options: [
          'Wait a week in case it comes back',
          'Ask Flavrly to sign you out everywhere and get a new SIM with your number',
          'Give your sign-in code to a friend',
          'Book a new shift',
        ],
        correctIndex: 1,
        explanation: 'Signing out everywhere closes your account on the stolen phone. You need your number to get a new sign-in code.',
        translations: {
          hi: {
            prompt: 'आपका फ़ोन चोरी हो गया। आपका अकाउंट कैसे सुरक्षित रहेगा?',
            options: [
              'एक हफ़्ता इंतज़ार करें, शायद मिल जाए',
              'Flavrly से हर जगह साइन आउट करवाएं और अपने नंबर की नई सिम लें',
              'दोस्त को अपना साइन-इन कोड दें',
              'नई शिफ़्ट बुक करें',
            ],
            explanation: 'हर जगह साइन आउट होने से चोरी हुए फ़ोन पर आपका अकाउंट बंद हो जाता है। नया साइन-इन कोड पाने के लिए आपका नंबर चाहिए।',
          },
        },
      },
    ],
  },
];

/**
 * Rider privacy notices and the rider agreement. The version + time a rider accepted are stored on
 * RiderProfile and in the audit log. Change a notice → change its version, and
 * riders are asked again.
 */
export type RiderConsentKind = 'kyc' | 'location' | 'agreement';

export const RIDER_CONSENT: Record<'kyc' | 'location', { version: string; title: string; points: string[]; accept: string }> = {
  kyc: {
    version: '2026-12-29',
    title: 'Before you upload your documents',
    points: [
      'We collect your document number, a photo or PDF of the document, and its dates.',
      'We use them only to confirm who you are and that you may ride: identity, licence, vehicle and insurance checks.',
      'Files are stored privately. Only you and the Flavrly team that reviews riders can open them. Document numbers are encrypted.',
      'PAN and licence numbers may be checked with an identity verification service.',
      'Aadhaar is your choice. You can give your PAN card instead, or an Aadhaar image with the first 8 digits hidden.',
      'You can ask us to delete your account and documents at any time from your Profile page.',
    ],
    accept: 'I agree to Flavrly using my documents for these checks',
  },
  location: {
    version: '2027-01-01',
    title: 'Location while you are online',
    points: ['The full notice is the "Location while you\'re online" screen in the rider app.'],
    accept: 'Continue',
  },
};

export interface AgreementText {
  title: string;
  intro: string;
  sections: { title: string; points: string[] }[];
  accept: string;
}

/**
 * The rider agreement about location and phone tracking. This is the only copy: the web page shows it and
 * the app loads it from GET /api/rider/consent. The days must match RIDER_INSIGHTS_RETENTION_DAYS (tested).
 */
export const RIDER_AGREEMENT: { version: string; text: Record<'en' | 'te', AgreementText> } = {
  version: '2027-01-01',
  text: {
    en: {
      title: 'Rider agreement: location and phone status',
      intro: 'This explains what the Flavrly Rider app shares while you work, who sees it and how you stop it.',
      sections: [
        {
          title: 'When we track',
          points: [
            'The app shares your location and phone status while you are online. This includes the time between orders.',
            'It stops when you go offline or sign out. We do not track you off duty.',
            'While it runs, your phone shows a Flavrly notification.',
          ],
        },
        {
          title: 'What we collect',
          points: [
            'Location: your GPS position, its accuracy, your speed and the time.',
            'Work times: when you go online or offline, and when your signal is lost and comes back.',
            'Phone status: phone model, Android version, app version, type of network, battery level and charging.',
            'Phone settings that can stop tracking: location switch, location permission, precise location, power saver, background battery limits, notifications, and how many location points wait on the phone.',
            'Signs of a false location, such as a fake GPS app or an impossible jump, and the result of the check that the app is genuine.',
            'We do not collect your calls, messages, contacts, photos on your phone, the list of your apps or your IMEI number.',
          ],
        },
        {
          title: 'Why we use it',
          points: [
            'To give you orders near you, to show the delivery on the map, and to check distance and time.',
            'To help you when your phone stops sending, and to find you when you press SOS.',
            'To stop fraud. A person reviews a flagged account.',
            'A low battery or a phone setting alone never lowers your pay or your rating.',
          ],
        },
        {
          title: 'Who sees it',
          points: [
            'Customers see where you are only while you deliver their order.',
            'Restaurants see where you are and your route only while you work on their order. They do not see your battery, phone model or phone settings.',
            'The Flavrly team sees your location, your last known place, your route, your work times and your phone status. When someone on the team opens your route or phone history, this is written to a log.',
            'People you send your live trip link to see your trip until the link ends. Your emergency contacts can get your location when you press SOS.',
          ],
        },
        {
          title: 'How long we keep it',
          points: [
            'Route points, online and offline times, and signs of a false location: 90 days.',
            'Battery and network history: 30 days. The latest phone status: up to 90 days after your phone last sent it.',
            'Your last known place stays until a newer one replaces it or your account is deleted.',
            'A short summary of each delivery, with distance and time but no map points, stays with the order.',
          ],
        },
        {
          title: 'How to stop',
          points: [
            'Go offline on the Home screen or sign out. Sharing stops at once.',
            'You can change the location permission in your phone settings at any time. Without it you may not get orders.',
            'You can ask us to delete your account from your Profile page.',
          ],
        },
        {
          title: 'Questions and complaints',
          points: [
            'Ask rider support in the app: Profile, then Help & Support.',
            'To complain about how we use your data, write to our grievance officer. The contact is on flavrly.in/grievance.',
            'If this text changes, we ask you again.',
          ],
        },
      ],
      accept: 'I have read this and I agree',
    },
    te: {
      title: 'రైడర్ ఒప్పందం: లొకేషన్, ఫోన్ స్థితి',
      intro: 'మీరు పని చేస్తున్నప్పుడు Flavrly రైడర్ యాప్ ఏం షేర్ చేస్తుంది, ఎవరు చూస్తారు, దాన్ని ఎలా ఆపాలి అనేది ఇక్కడ ఉంది.',
      sections: [
        {
          title: 'ఎప్పుడు ట్రాక్ చేస్తాం',
          points: [
            'మీరు ఆన్‌లైన్‌లో ఉన్నప్పుడు యాప్ మీ లొకేషన్, ఫోన్ స్థితిని షేర్ చేస్తుంది. ఆర్డర్ల మధ్య ఖాళీగా ఉన్న టైమ్ కూడా ఇందులో ఉంటుంది.',
            'మీరు ఆఫ్‌లైన్‌కు వెళ్తే లేదా సైన్ అవుట్ చేస్తే ఇది ఆగిపోతుంది. డ్యూటీలో లేనప్పుడు మిమ్మల్ని ట్రాక్ చేయం.',
            'ఇది నడుస్తున్నంతసేపు మీ ఫోన్‌లో Flavrly నోటిఫికేషన్ కనిపిస్తుంది.',
          ],
        },
        {
          title: 'ఏం సేకరిస్తాం',
          points: [
            'లొకేషన్: మీ GPS లొకేషన్, అది ఎంత కచ్చితంగా ఉంది, మీ వేగం, టైమ్.',
            'పని టైమ్‌లు: మీరు ఎప్పుడు ఆన్‌లైన్‌కు, ఆఫ్‌లైన్‌కు వెళ్లారు, సిగ్నల్ ఎప్పుడు పోయి ఎప్పుడు వచ్చింది.',
            'ఫోన్ స్థితి: ఫోన్ మోడల్, Android వెర్షన్, యాప్ వెర్షన్, నెట్‌వర్క్ రకం, బ్యాటరీ ఎంత ఉంది, ఛార్జ్ అవుతోందా.',
            'ట్రాకింగ్‌ను ఆపగల ఫోన్ సెట్టింగ్‌లు: లొకేషన్ స్విచ్, లొకేషన్ అనుమతి, కచ్చితమైన లొకేషన్, పవర్ సేవర్, బ్యాక్‌గ్రౌండ్ బ్యాటరీ పరిమితులు, నోటిఫికేషన్లు, ఫోన్‌లో ఎన్ని లొకేషన్ పాయింట్లు పంపడానికి వేచి ఉన్నాయి.',
            'తప్పుడు లొకేషన్ గుర్తులు, ఉదాహరణకు ఫేక్ GPS యాప్ లేదా అసాధ్యమైన కదలిక, యాప్ అసలైనదేనా అనే చెక్ ఫలితం.',
            'మీ కాల్స్, మెసేజ్‌లు, కాంటాక్ట్‌లు, ఫోన్‌లోని ఫోటోలు, మీ యాప్‌ల లిస్ట్, IMEI నంబర్ సేకరించం.',
          ],
        },
        {
          title: 'ఎందుకు వాడతాం',
          points: [
            'మీకు దగ్గరలోని ఆర్డర్లు ఇవ్వడానికి, డెలివరీని మ్యాప్‌లో చూపించడానికి, దూరం, టైమ్ చెక్ చేయడానికి.',
            'మీ ఫోన్ నుంచి లొకేషన్ రావడం ఆగితే సహాయం చేయడానికి, మీరు SOS నొక్కితే మిమ్మల్ని కనుక్కోవడానికి.',
            'మోసాలు ఆపడానికి. ఫ్లాగ్ అయిన అకౌంట్‌ను ఒక వ్యక్తి రివ్యూ చేస్తారు.',
            'బ్యాటరీ తక్కువగా ఉండటం లేదా ఫోన్ సెట్టింగ్ వల్ల మాత్రమే మీ డబ్బు గానీ రేటింగ్ గానీ ఎప్పుడూ తగ్గదు.',
          ],
        },
        {
          title: 'ఎవరు చూస్తారు',
          points: [
            'మీరు వాళ్ల ఆర్డర్ డెలివరీ చేస్తున్నప్పుడు మాత్రమే మీరు ఎక్కడ ఉన్నారో కస్టమర్లు చూస్తారు.',
            'మీరు వాళ్ల ఆర్డర్‌పై పని చేస్తున్నప్పుడు మాత్రమే మీరు ఎక్కడ ఉన్నారో, మీ రూట్‌ను రెస్టారెంట్లు చూస్తాయి. మీ బ్యాటరీ, ఫోన్ మోడల్, ఫోన్ సెట్టింగ్‌లు వాళ్లకు కనిపించవు.',
            'Flavrly టీమ్ మీ లొకేషన్, చివరిగా తెలిసిన చోటు, రూట్, పని టైమ్‌లు, ఫోన్ స్థితి చూస్తుంది. టీమ్‌లో ఎవరైనా మీ రూట్ లేదా ఫోన్ హిస్టరీ తెరిస్తే అది లాగ్‌లో నమోదవుతుంది.',
            'మీరు లైవ్ ట్రిప్ లింక్ పంపినవాళ్లు ఆ లింక్ ముగిసేవరకు మీ ట్రిప్ చూస్తారు. మీరు SOS నొక్కితే మీ అత్యవసర కాంటాక్ట్‌లకు మీ లొకేషన్ వెళ్లవచ్చు.',
          ],
        },
        {
          title: 'ఎంతకాలం ఉంచుతాం',
          points: [
            'రూట్ పాయింట్లు, ఆన్‌లైన్ ఆఫ్‌లైన్ టైమ్‌లు, తప్పుడు లొకేషన్ గుర్తులు: 90 రోజులు.',
            'బ్యాటరీ, నెట్‌వర్క్ హిస్టరీ: 30 రోజులు. చివరి ఫోన్ స్థితి: మీ ఫోన్ చివరిగా పంపిన తర్వాత 90 రోజుల వరకు.',
            'చివరిగా తెలిసిన చోటు, కొత్తది వచ్చేవరకు లేదా మీ అకౌంట్ తొలగించేవరకు ఉంటుంది.',
            'ఒక్కో డెలివరీకి దూరం, టైమ్ ఉన్న చిన్న సారాంశం ఆర్డర్‌తో ఉంటుంది. అందులో మ్యాప్ పాయింట్లు ఉండవు.',
          ],
        },
        {
          title: 'ఎలా ఆపాలి',
          points: [
            'హోమ్ స్క్రీన్‌లో ఆఫ్‌లైన్‌కు వెళ్లండి లేదా సైన్ అవుట్ చేయండి. షేరింగ్ వెంటనే ఆగిపోతుంది.',
            'ఫోన్ సెట్టింగ్‌లలో లొకేషన్ అనుమతిని ఎప్పుడైనా మార్చవచ్చు. అది లేకపోతే మీకు ఆర్డర్లు రాకపోవచ్చు.',
            'మీ ప్రొఫైల్ పేజీ నుంచి అకౌంట్ తొలగించమని అడగవచ్చు.',
          ],
        },
        {
          title: 'ప్రశ్నలు, ఫిర్యాదులు',
          points: [
            'యాప్‌లో రైడర్ సపోర్ట్‌ను అడగండి: ప్రొఫైల్, తర్వాత సహాయం & సపోర్ట్.',
            'మీ డేటాను మేం వాడే తీరుపై ఫిర్యాదు చేయాలంటే మా గ్రీవెన్స్ ఆఫీసర్‌కు రాయండి. వివరాలు flavrly.in/grievance లో ఉన్నాయి.',
            'ఈ వివరాలు మారితే మిమ్మల్ని మళ్లీ అడుగుతాం.',
          ],
        },
      ],
      accept: 'ఇది చదివాను, ఒప్పుకుంటున్నాను',
    },
  },
};

/** Versions POST /api/rider/consent accepts. Rider app 1.2.1 still sends the older location notice. */
export const ACCEPTED_VERSIONS: Record<RiderConsentKind, string[]> = {
  kyc: [RIDER_CONSENT.kyc.version],
  location: [RIDER_CONSENT.location.version, '2026-12-29'],
  agreement: [RIDER_AGREEMENT.version],
};

/** Subject of the support ticket opened by a deletion request; staff tools look for it. */
export const DELETION_TICKET_SUBJECT = 'Delete my rider account and documents';

import { LandRecord } from '../types';

export const getSampleRecords = (): LandRecord[] => {
  const records: LandRecord[] = [];

  // --- 1. PERFECT RECONCILED RECORDS (Survey 101, 120, 121, etc.) ---
  records.push(
    // DLR Side
    {
      id: 'dlr_1',
      lpmNo: '1',
      surveyNo: '101',
      khataNo: '12',
      pattadarName: 'J. Ramachandra Reddy',
      relationName: 'Narayana Reddy',
      aadhaar: '4532-1294-8831',
      mobile: '9848022311',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 1.450,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    // Adangal Side
    {
      id: 'ad_1',
      lpmNo: '1',
      surveyNo: '101',
      khataNo: '12',
      pattadarName: 'J. Ramachandra Reddy',
      relationName: 'Narayana Reddy',
      aadhaar: '4532-1294-8831',
      mobile: '9848022311',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 1.450,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 2. EXTENT MISMATCH (Survey 102) ---
  records.push(
    // DLR Side
    {
      id: 'dlr_2',
      lpmNo: '2',
      surveyNo: '102',
      khataNo: '45',
      pattadarName: 'B. Venkata Ramana',
      relationName: 'Obayya',
      aadhaar: '7321-8843-1294',
      mobile: '9440512831',
      landNature: 'Inam freehold',
      landNatureBroad: 'Inam',
      landNatureSub: 'Inam',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 1.200, // DLR LPM Extent is 1.200
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    // Adangal Side
    {
      id: 'ad_2',
      lpmNo: '2',
      surveyNo: '102',
      khataNo: '45',
      pattadarName: 'B. Venkata Ramana',
      relationName: 'Obayya',
      aadhaar: '7321-8843-1294',
      mobile: '9440512831',
      landNature: 'Inam freehold',
      landNatureBroad: 'Inam',
      landNatureSub: 'Inam',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 1.500, // Adangal Enjoyer Extent is 1.500 -> 0.300 mismatch!
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 3. CATEGORY MISMATCH (Survey 103) ---
  records.push(
    // DLR Side
    {
      id: 'dlr_3',
      lpmNo: '3',
      surveyNo: '103',
      khataNo: '62',
      pattadarName: 'T. Subbarayudu',
      relationName: 'Subbanna',
      aadhaar: '2104-9932-1142',
      mobile: '7702112344',
      landNature: 'Govt Land', // DLR says Government
      landNatureBroad: 'Govt Land',
      landNatureSub: 'Govt',
      landClassification: 'Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Poramboke',
      extent: 0.750,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Non-Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    // Adangal Side
    {
      id: 'ad_3',
      lpmNo: '3',
      surveyNo: '103',
      khataNo: '62',
      pattadarName: 'T. Subbarayudu',
      relationName: 'Subbanna',
      aadhaar: '2104-9932-1142',
      mobile: '7702112344',
      landNature: 'Assigned freehold', // Adangal says Assigned
      landNatureBroad: 'Assigned Land',
      landNatureSub: 'Assigned',
      landClassification: 'Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Poramboke',
      extent: 0.750,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 4. KHATA MISMATCH (Survey 104) ---
  records.push(
    // DLR Side
    {
      id: 'dlr_4',
      lpmNo: '4',
      surveyNo: '104',
      khataNo: '88', // DLR has Khata 88
      pattadarName: 'Ch. Madhusudhan Rao',
      relationName: 'Narasinga Rao',
      aadhaar: '8922-1324-4531',
      mobile: '9123456789',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 2.100,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    // Adangal Side
    {
      id: 'ad_4',
      lpmNo: '4',
      surveyNo: '104',
      khataNo: '89', // Adangal has Khata 89 -> Khata differs!
      pattadarName: 'Ch. Madhusudhan Rao',
      relationName: 'Narasinga Rao',
      aadhaar: '8922-1324-4531',
      mobile: '9123456789',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 2.100,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 5. ORPHAN ADANGAL (Survey 105) ---
  records.push(
    {
      id: 'ad_5',
      lpmNo: '5',
      surveyNo: '105',
      khataNo: '134',
      pattadarName: 'P. Venugopal',
      relationName: 'Sanjeevappa',
      aadhaar: '5421-9988-1234',
      mobile: '8885551212',
      landNature: 'Wakf Land',
      landNatureBroad: 'Wakf Land',
      landNatureSub: 'Wakf',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 3.450,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 6. ORPHAN DLR (Survey 106) ---
  records.push(
    {
      id: 'dlr_6',
      lpmNo: '6',
      surveyNo: '106',
      khataNo: '241',
      pattadarName: 'Forest Department',
      relationName: 'Govt Of AP',
      aadhaar: '',
      mobile: '',
      landNature: 'Forest Land',
      landNatureBroad: 'Forest Land',
      landNatureSub: 'Forest',
      landClassification: 'Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Poramboke',
      extent: 15.600,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Non-Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    }
  );

  // --- 7. JOINT CULTIVATION (Survey 107) ---
  records.push(
    // DLR Side - Rama Rao
    {
      id: 'dlr_7_1',
      lpmNo: '7',
      surveyNo: '107',
      khataNo: '302',
      pattadarName: 'Rama Rao',
      relationName: 'Vasudeva Rao',
      aadhaar: '1234-5678-9012',
      mobile: '9849012345',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 0.500,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'Yes', // Joint cultivator!
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    // DLR Side - Krishna Rao
    {
      id: 'dlr_7_2',
      lpmNo: '7',
      surveyNo: '107',
      khataNo: '302',
      pattadarName: 'Krishna Rao',
      relationName: 'Vasudeva Rao',
      aadhaar: '5678-9012-3456',
      mobile: '9849012346',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 0.500,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'Yes', // Joint cultivator!
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    // Adangal Enjoyer Record - Total Joint Extent 1.000
    {
      id: 'ad_7',
      lpmNo: '7',
      surveyNo: '107',
      khataNo: '302',
      pattadarName: 'Rama Rao & Joint Cultivators',
      relationName: 'Vasudeva Rao',
      aadhaar: '1234-5678-9012',
      mobile: '9849012345',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 1.000,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 8. GOVT LAND HAS AADHAAR (Rule 14 Violation) ---
  records.push(
    {
      id: 'dlr_8',
      lpmNo: '8',
      surveyNo: '108',
      khataNo: '1', // Government Ledger Book No
      pattadarName: 'Government Poramboke (Cart Track)',
      relationName: 'Collector Office',
      aadhaar: '8832-1104-9453', // Violated: Govt land should not have Aadhaar
      mobile: '9000100010',
      landNature: 'Govt Land',
      landNatureBroad: 'Govt Land',
      landNatureSub: 'Govt',
      landClassification: 'Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Poramboke',
      extent: 0.450,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Non-Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'ad_8',
      lpmNo: '8',
      surveyNo: '108',
      khataNo: '1',
      pattadarName: 'Government Poramboke',
      relationName: 'Collector Office',
      aadhaar: '',
      mobile: '9000100010',
      landNature: 'Govt Land',
      landNatureBroad: 'Govt Land',
      landNatureSub: 'Govt',
      landClassification: 'Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Poramboke',
      extent: 0.450,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 9. PATTA LAND MISSING AADHAAR (Rule 16 Violation) ---
  records.push(
    {
      id: 'dlr_9',
      lpmNo: '9',
      surveyNo: '109',
      khataNo: '52',
      pattadarName: 'K. Sanyasi Naidu',
      relationName: 'Appala Naidu',
      aadhaar: '', // Violated: Patta land must have Aadhaar No!
      mobile: '9988776655',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 1.820,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'ad_9',
      lpmNo: '9',
      surveyNo: '109',
      khataNo: '52',
      pattadarName: 'K. Sanyasi Naidu',
      relationName: 'Appala Naidu',
      aadhaar: '',
      mobile: '9988776655',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 1.820,
      isDlr: false,
      source: 'Adangal'
    }
  );

  // --- 10. MULTIPLE AADHAAR FOR ONE PATTADAR (Rule 17a) ---
  records.push(
    {
      id: 'dlr_10_1',
      lpmNo: '10',
      surveyNo: '110',
      khataNo: '77',
      pattadarName: 'K. Satish Kumar',
      relationName: 'Satyanarayana',
      aadhaar: '1111-2222-3333', // First Aadhaar
      mobile: '9440123456',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 0.900,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'dlr_10_2',
      lpmNo: '11',
      surveyNo: '111',
      khataNo: '77',
      pattadarName: 'K. Satish Kumar', // Same name, different land record/Aadhaar
      relationName: 'Satyanarayana',
      aadhaar: '8888-8888-8888', // Violated: different Aadhaar for same name!
      mobile: '9440123456',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 1.100,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    }
  );

  // --- 11. ONE AADHAAR FOR MULTIPLE PATTADARS (Rule 17b) ---
  records.push(
    {
      id: 'dlr_11_1',
      lpmNo: '12',
      surveyNo: '112',
      khataNo: '125',
      pattadarName: 'M. Venkatesh',
      relationName: 'Subbaiah',
      aadhaar: '9999-8888-7777', // Same Aadhaar
      mobile: '9866123450',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 0.550,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'dlr_11_2',
      lpmNo: '13',
      surveyNo: '113',
      khataNo: '190',
      pattadarName: 'P. Ramesh', // Violated: different name with same Aadhaar
      relationName: 'Srinivas',
      aadhaar: '9999-8888-7777', // Same Aadhaar!
      mobile: '9848011223',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 0.700,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    }
  );

  // --- 12. PATTADAR WITH MULTIPLE KHATAS (Rule 19a) ---
  records.push(
    {
      id: 'dlr_12_1',
      lpmNo: '14',
      surveyNo: '114',
      khataNo: '201', // First Khata
      pattadarName: 'R. Gopal',
      relationName: 'Kistaiah',
      aadhaar: '5566-7788-9900',
      mobile: '9393012345',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 1.150,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'dlr_12_2',
      lpmNo: '15',
      surveyNo: '115',
      khataNo: '202', // Violated: Second Khata for same Pattadar!
      pattadarName: 'R. Gopal',
      relationName: 'Kistaiah',
      aadhaar: '5566-7788-9900',
      mobile: '9393012345',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 2.300,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    }
  );

  // --- 13. JUNK CHARACTERS IN NAME (Rule 20) ---
  records.push(
    {
      id: 'dlr_13',
      lpmNo: '16',
      surveyNo: '116',
      khataNo: '112',
      pattadarName: 'G. Lakshman@an', // Junk character '@'
      relationName: 'Ramanujam',
      aadhaar: '3241-5523-9911',
      mobile: '9701234567',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 1.050,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    }
  );

  // --- 14. LPM WITH ZERO KHATA (Rule 19b) ---
  records.push(
    {
      id: 'dlr_14',
      lpmNo: '17',
      surveyNo: '117',
      khataNo: '0', // Violated: Khata is 0!
      pattadarName: 'Unclaimed Waste Land',
      relationName: 'Unknown',
      aadhaar: '',
      mobile: '',
      landNature: 'Govt Land',
      landNatureBroad: 'Govt Land',
      landNatureSub: 'Govt',
      landClassification: 'Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Poramboke',
      extent: 4.800,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Non-Agriculture',
      titleConfirmation: 'NO',
      source: 'DLR'
    }
  );

  // --- 15. DUPLICATE LPM NUMBER (Rule 1 / Pivot 1) ---
  records.push(
    {
      id: 'dlr_15_1',
      lpmNo: '52', // Duplicate LPM Number!
      surveyNo: '118',
      khataNo: '64',
      pattadarName: 'V. Krishna Murthy',
      relationName: 'Ramana',
      aadhaar: '2222-3333-4444',
      mobile: '9550112233',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 1.250,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'dlr_15_2',
      lpmNo: '52', // Duplicate LPM Number!
      surveyNo: '119',
      khataNo: '95',
      pattadarName: 'K. Subba Rao',
      relationName: 'Appanna',
      aadhaar: '5555-6666-7777',
      mobile: '9123123123',
      landNature: 'Endowment Land',
      landNatureBroad: 'Endowment Land',
      landNatureSub: 'Endowment',
      landClassification: 'Wet',
      landClassificationBroad: 'Wet',
      landClassificationSub: 'Wet',
      extent: 0.950,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    }
  );

  // --- 16. ADDITIONAL REALISTIC RECORDS FOR LAND NATURES ---
  records.push(
    // Endowment Land
    {
      id: 'dlr_end_1',
      lpmNo: '20',
      surveyNo: '120',
      khataNo: '2',
      pattadarName: 'Sri Venkateswara Temple Trust',
      relationName: 'Endowments Dept',
      aadhaar: '',
      mobile: '9900990099',
      landNature: 'Endowment Land',
      landNatureBroad: 'Endowment Land',
      landNatureSub: 'Endowment',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 4.500,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'ad_end_1',
      lpmNo: '20',
      surveyNo: '120',
      khataNo: '2',
      pattadarName: 'Sri Venkateswara Temple Trust',
      relationName: 'Endowments Dept',
      aadhaar: '',
      mobile: '9900990099',
      landNature: 'Endowment Land',
      landNatureBroad: 'Endowment Land',
      landNatureSub: 'Endowment',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 4.500,
      isDlr: false,
      source: 'Adangal'
    },
    // Irrigated Dry (ID) Land
    {
      id: 'dlr_id_1',
      lpmNo: '21',
      surveyNo: '121',
      khataNo: '81',
      pattadarName: 'N. Chandrasekhar',
      relationName: 'Nageswara Rao',
      aadhaar: '6621-1234-9988',
      mobile: '9848123123',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Irrigated Dry',
      landClassificationBroad: 'Irrigated Dry',
      landClassificationSub: 'Irrigated Dry',
      extent: 2.850,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'YES',
      source: 'DLR'
    },
    {
      id: 'ad_id_1',
      lpmNo: '21',
      surveyNo: '121',
      khataNo: '81',
      pattadarName: 'N. Chandrasekhar',
      relationName: 'Nageswara Rao',
      aadhaar: '6621-1234-9988',
      mobile: '9848123123',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Irrigated Dry',
      landClassificationBroad: 'Irrigated Dry',
      landClassificationSub: 'Irrigated Dry',
      extent: 2.850,
      isDlr: false,
      source: 'Adangal'
    },
    // --- Sample Deleted Entries with (Deleted by JC & Deleted by MRO) remarks ---
    {
      id: 'dlr_del_1',
      lpmNo: '99',
      surveyNo: '199',
      khataNo: '999',
      pattadarName: 'Cancelled Entry (Old Record)',
      relationName: '---',
      aadhaar: '0000-0000-0000',
      mobile: '---',
      landNature: 'Patta Land',
      landNatureBroad: 'Patta Land',
      landNatureSub: 'Patta',
      landClassification: 'Dry',
      landClassificationBroad: 'Dry',
      landClassificationSub: 'Dry',
      extent: 3.500,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Agriculture',
      titleConfirmation: 'NO',
      remarks: 'Deleted by JC',
      source: 'DLR'
    },
    {
      id: 'dlr_del_2',
      lpmNo: '100',
      surveyNo: '200',
      khataNo: '998',
      pattadarName: 'Duplicate Allocation (Old)',
      relationName: '---',
      aadhaar: '0000-0000-0000',
      mobile: '---',
      landNature: 'Government Land',
      landNatureBroad: 'Government Land',
      landNatureSub: 'Poramboke',
      landClassification: 'Assigned Poramboke',
      landClassificationBroad: 'Poramboke',
      landClassificationSub: 'Assigned Poramboke',
      extent: 1.250,
      isDlr: true,
      rowCheck: 'LPM_RECORD',
      jointCultivator: 'No',
      landUse: 'Non-Agriculture',
      titleConfirmation: 'NO',
      remarks: 'Deleted by MRO',
      source: 'DLR'
    }
  );

  return records;
};

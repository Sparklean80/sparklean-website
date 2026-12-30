// AUTO-GENERATED from js/serviceFlows.js. Run: node scripts/generate-quote-schema.mjs
export const QUOTE_SCHEMA = {
 "universal": {
  "fullName": {
   "type": "text",
   "max": 120
  },
  "phone": {
   "type": "tel",
   "max": 32
  },
  "email": {
   "type": "email",
   "max": 160
  },
  "location": {
   "type": "text",
   "max": 120
  }
 },
 "categories": {
  "residential": {
   "label": "Recurring residential care",
   "fields": {
    "bedrooms": {
     "type": "select",
     "options": [
      "1",
      "2",
      "3",
      "4",
      "5+"
     ]
    },
    "bathrooms": {
     "type": "select",
     "options": [
      "1",
      "2",
      "3",
      "4",
      "5+"
     ]
    },
    "sqftBand": {
     "type": "select",
     "options": [
      "lt2500",
      "2500-4000",
      "4000-6000",
      "6000plus"
     ]
    },
    "pets": {
     "type": "select",
     "options": [
      "none",
      "dogs",
      "cats",
      "other"
     ]
    },
    "frequency": {
     "type": "select",
     "options": [
      "weekly",
      "biweekly",
      "monthly",
      "oneTime"
     ]
    },
    "continueAfterOneTime": {
     "type": "select",
     "options": [
      "yesDiscuss",
      "notNow",
      "unsure"
     ]
    },
    "deepClean": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "unsure"
     ]
    },
    "occupied": {
     "type": "select",
     "options": [
      "occupied",
      "vacant",
      "flexible"
     ]
    },
    "notesResidential": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "condoHighRise": {
   "label": "Condo / high-rise",
   "fields": {
    "floorNumber": {
     "type": "text",
     "max": 40
    },
    "elevator": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "freight",
      "unsure"
     ]
    },
    "hoaRules": {
     "type": "select",
     "options": [
      "none",
      "yes",
      "unsure"
     ]
    },
    "balconyGlass": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "condoOccupied": {
     "type": "select",
     "options": [
      "occupied",
      "vacant",
      "flexible"
     ]
    },
    "notesCondo": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "luxuryEstate": {
   "label": "Luxury estate",
   "fields": {
    "estateSqft": {
     "type": "select",
     "options": [
      "4000-8000",
      "8000-12000",
      "12000plus",
      "preferNot"
     ]
    },
    "staffOnSite": {
     "type": "select",
     "options": [
      "none",
      "sometimes",
      "daily",
      "unsure"
     ]
    },
    "security": {
     "type": "select",
     "options": [
      "none",
      "gate",
      "alarm",
      "other"
     ]
    },
    "frequencyEstate": {
     "type": "select",
     "options": [
      "weekly",
      "biweekly",
      "custom",
      "oneTime"
     ]
    },
    "notesEstate": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "moveInOut": {
   "label": "Move-in / move-out",
   "fields": {
    "moveType": {
     "type": "select",
     "options": [
      "moveIn",
      "moveOut",
      "both",
      "other"
     ]
    },
    "moveDate": {
     "type": "text",
     "max": 120
    },
    "emptyHome": {
     "type": "select",
     "options": [
      "empty",
      "partial",
      "furnished"
     ]
    },
    "notesMove": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "airbnbRental": {
   "label": "Airbnb / rental",
   "fields": {
    "turnsPerMonth": {
     "type": "select",
     "options": [
      "1-2",
      "3-6",
      "7plus",
      "seasonal"
     ]
    },
    "linensLaundry": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "sometimes"
     ]
    },
    "restock": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "notesAirbnb": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "commercialOffice": {
   "label": "Commercial office",
   "fields": {
    "officeSize": {
     "type": "select",
     "options": [
      "lt2500",
      "2500-10000",
      "10000plus",
      "unsure"
     ]
    },
    "employees": {
     "type": "select",
     "options": [
      "1-10",
      "11-50",
      "51-150",
      "150plus",
      "unsure"
     ]
    },
    "daysPerWeek": {
     "type": "select",
     "options": [
      "1",
      "2",
      "3",
      "4",
      "5",
      "custom"
     ]
    },
    "dayNight": {
     "type": "select",
     "options": [
      "day",
      "night",
      "flex"
     ]
    },
    "restrooms": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "limited"
     ]
    },
    "trashService": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "multiSuite": {
     "type": "select",
     "options": [
      "single",
      "multi",
      "unsure"
     ]
    },
    "notesCommercial": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "medicalOffice": {
   "label": "Medical Office",
   "fields": {
    "medicalSqft": {
     "type": "select",
     "options": [
      "lt2500",
      "2500-6000",
      "6000plus",
      "unsure"
     ]
    },
    "examRooms": {
     "type": "select",
     "options": [
      "0-3",
      "4-8",
      "9plus",
      "na"
     ]
    },
    "afterHoursAccess": {
     "type": "select",
     "options": [
      "yes",
      "limited",
      "no",
      "unsure"
     ]
    },
    "disinfectCadence": {
     "type": "select",
     "options": [
      "daily",
      "3x",
      "weekly",
      "custom"
     ]
    },
    "daysPerWeek": {
     "type": "select",
     "options": [
      "1",
      "2",
      "3",
      "4",
      "5",
      "custom"
     ]
    },
    "restrooms": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "limited"
     ]
    },
    "notesMedical": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "facilityJanitorial": {
   "label": "Facility / janitorial",
   "fields": {
    "facilityType": {
     "type": "select",
     "options": [
      "medical",
      "retail",
      "industrial",
      "education",
      "hospitality",
      "other"
     ]
    },
    "facilitySqft": {
     "type": "select",
     "options": [
      "lt10000",
      "10000-50000",
      "50000plus",
      "unsure"
     ]
    },
    "floors": {
     "type": "select",
     "options": [
      "1",
      "2",
      "3",
      "4plus",
      "unsure"
     ]
    },
    "trafficLevel": {
     "type": "select",
     "options": [
      "low",
      "medium",
      "high",
      "veryHigh"
     ]
    },
    "currentProvider": {
     "type": "select",
     "options": [
      "none",
      "inHouse",
      "vendor",
      "unsure"
     ]
    },
    "dayPorter": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "maybe"
     ]
    },
    "consumables": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "notesFacility": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "retailHospitality": {
   "label": "Retail / hospitality",
   "fields": {
    "retailSqft": {
     "type": "select",
     "options": [
      "lt1500",
      "1500-5000",
      "5000plus",
      "unsure"
     ]
    },
    "peakTraffic": {
     "type": "select",
     "options": [
      "low",
      "moderate",
      "high",
      "seasonal"
     ]
    },
    "storefrontGlass": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "dayNight": {
     "type": "select",
     "options": [
      "beforeOpen",
      "afterClose",
      "offPeak",
      "flex"
     ]
    },
    "notesRetail": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "hoaCommunity": {
   "label": "HOA / community",
   "fields": {
    "hoaCommonSqft": {
     "type": "select",
     "options": [
      "lt25000",
      "25000-80000",
      "80000plus",
      "unsure"
     ]
    },
    "amenityTypes": {
     "type": "select",
     "options": [
      "pool",
      "club",
      "gate",
      "mixed",
      "other"
     ]
    },
    "gateAccessModel": {
     "type": "select",
     "options": [
      "staffed",
      "code",
      "open",
      "mixed"
     ]
    },
    "hoaMeetingCadence": {
     "type": "select",
     "options": [
      "monthly",
      "quarterly",
      "annual",
      "unsure"
     ]
    },
    "notesHoa": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "postConstruction": {
   "label": "Post-construction",
   "fields": {
    "cleanPhase": {
     "type": "select",
     "options": [
      "rough",
      "final",
      "touchup",
      "unsure"
     ]
    },
    "activeConstruction": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "windingDown"
     ]
    },
    "builderOrOwner": {
     "type": "select",
     "options": [
      "builder",
      "homeowner",
      "propertyMgr",
      "other"
     ]
    },
    "constructionPhase": {
     "type": "select",
     "options": [
      "roughIn",
      "drywallFinish",
      "fixtures",
      "punch",
      "turnover"
     ]
    },
    "punchListStatus": {
     "type": "select",
     "options": [
      "notStarted",
      "open",
      "mostlyDone",
      "complete"
     ]
    },
    "timelinePc": {
     "type": "text",
     "max": 160
    },
    "dustLevel": {
     "type": "select",
     "options": [
      "light",
      "moderate",
      "heavy",
      "unsure"
     ]
    },
    "stickersPaint": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "pcSqft": {
     "type": "select",
     "options": [
      "lt3000",
      "3000-6000",
      "6000plus",
      "unsure"
     ]
    },
    "notesPc": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "windowCleaning": {
   "label": "Window cleaning",
   "fields": {
    "intExt": {
     "type": "select",
     "options": [
      "interior",
      "exterior",
      "both",
      "unsure"
     ]
    },
    "waterfront": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "stories": {
     "type": "select",
     "options": [
      "1",
      "2",
      "3",
      "4plus",
      "unsure"
     ]
    },
    "ladderAccess": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "discuss"
     ]
    },
    "glassAmount": {
     "type": "select",
     "options": [
      "small",
      "moderate",
      "extensive",
      "unsure"
     ]
    },
    "screensTracks": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "partial"
     ]
    },
    "notesWindows": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "specializedAddons": {
   "label": "Specialized add-ons",
   "fields": {
    "addonFocus": {
     "type": "select",
     "options": [
      "tile",
      "windows",
      "kitchen",
      "bedBath",
      "dishes",
      "laundry",
      "mixed"
     ]
    },
    "pairedService": {
     "type": "select",
     "options": [
      "yes",
      "no",
      "unsure"
     ]
    },
    "notesAddons": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "innerCircle": {
   "label": "Inner Circle membership",
   "fields": {
    "innerCadence": {
     "type": "select",
     "options": [
      "weekly",
      "biweekly",
      "monthly",
      "custom",
      "unsure"
     ]
    },
    "innerHomeProfile": {
     "type": "select",
     "options": [
      "singleFamily",
      "condo",
      "estate",
      "other"
     ]
    },
    "innerSeasonalPattern": {
     "type": "select",
     "options": [
      "yearRound",
      "seasonal",
      "mixed",
      "preferDiscuss"
     ]
    },
    "innerSparkleanHistory": {
     "type": "select",
     "options": [
      "notYet",
      "current",
      "past",
      "preferNot"
     ]
    },
    "notesInnerCircle": {
     "type": "textarea",
     "max": 1200
    }
   }
  },
  "referral": {
   "label": "Client / partner referral",
   "fields": {
    "fullName": {
     "type": "text",
     "max": 120
    },
    "phone": {
     "type": "tel",
     "max": 32
    },
    "email": {
     "type": "email",
     "max": 160
    },
    "referredName": {
     "type": "text",
     "max": 160
    },
    "referredPhone": {
     "type": "tel",
     "max": 32
    },
    "referredEmail": {
     "type": "email",
     "max": 160
    },
    "referralType": {
     "type": "select",
     "options": [
      "homeowner",
      "realtor",
      "builder",
      "property_manager",
      "home_watch",
      "interior_designer",
      "commercial"
     ]
    },
    "referralPermission": {
     "type": "select",
     "options": [
      "yes",
      "no"
     ]
    },
    "notesReferral": {
     "type": "textarea",
     "max": 1200
    },
    "referralConsent": {
     "type": "select",
     "options": [
      "agree",
      "disagree"
     ]
    }
   }
  }
 }
};

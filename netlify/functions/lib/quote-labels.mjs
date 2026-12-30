// AUTO-GENERATED from js/serviceFlows.js. Run: node scripts/generate-quote-schema.mjs
export const QUOTE_LABELS = {
 "residential": {
  "bedrooms": {
   "label": "Bedrooms",
   "options": {
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5+": "5 or more"
   }
  },
  "bathrooms": {
   "label": "Bathrooms",
   "options": {
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5+": "5 or more"
   }
  },
  "sqftBand": {
   "label": "Approximate square footage",
   "options": {
    "lt2500": "Under 2,500",
    "2500-4000": "2,500 – 4,000",
    "4000-6000": "4,000 – 6,000",
    "6000plus": "6,000+"
   }
  },
  "pets": {
   "label": "Pets in the home?",
   "options": {
    "none": "None",
    "dogs": "Dogs",
    "cats": "Cats",
    "other": "Other / multiple"
   }
  },
  "frequency": {
   "label": "Preferred cadence",
   "options": {
    "weekly": "Weekly recurring",
    "biweekly": "Every two weeks",
    "monthly": "Monthly recurring",
    "oneTime": "One-time first visit / as needed"
   }
  },
  "continueAfterOneTime": {
   "label": "Would you like us to discuss continuing care after the first visit?",
   "options": {
    "yesDiscuss": "Yes — discuss recurring options",
    "notNow": "Not right now",
    "unsure": "Not sure yet"
   }
  },
  "deepClean": {
   "label": "Do you need a first-time or deep clean to start?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "unsure": "Not sure yet"
   }
  },
  "occupied": {
   "label": "Will the home be occupied during service?",
   "options": {
    "occupied": "Occupied",
    "vacant": "Vacant",
    "flexible": "Flexible"
   }
  },
  "notesResidential": {
   "label": "Anything else we should know?"
  }
 },
 "condoHighRise": {
  "floorNumber": {
   "label": "Floor level"
  },
  "elevator": {
   "label": "Elevator access for equipment?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "freight": "Freight elevator",
    "unsure": "Unsure"
   }
  },
  "hoaRules": {
   "label": "HOA or building restrictions we should respect?",
   "options": {
    "none": "None known",
    "yes": "Yes — details below",
    "unsure": "Not sure"
   }
  },
  "balconyGlass": {
   "label": "Balcony or exterior glass to include?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial"
   }
  },
  "condoOccupied": {
   "label": "Occupied or vacant during service?",
   "options": {
    "occupied": "Occupied",
    "vacant": "Vacant",
    "flexible": "Flexible"
   }
  },
  "notesCondo": {
   "label": "Building name or access notes"
  }
 },
 "luxuryEstate": {
  "estateSqft": {
   "label": "Approximate total square footage",
   "options": {
    "4000-8000": "4,000 – 8,000",
    "8000-12000": "8,000 – 12,000",
    "12000plus": "12,000+",
    "preferNot": "Prefer to discuss"
   }
  },
  "staffOnSite": {
   "label": "Household staff or vendors on site?",
   "options": {
    "none": "None",
    "sometimes": "Sometimes",
    "daily": "Daily",
    "unsure": "Unsure"
   }
  },
  "security": {
   "label": "Security or gate protocols?",
   "options": {
    "none": "None",
    "gate": "Gate / guard",
    "alarm": "Alarm / codes",
    "other": "Other"
   }
  },
  "frequencyEstate": {
   "label": "Preferred cadence",
   "options": {
    "weekly": "Weekly",
    "biweekly": "Every two weeks",
    "custom": "Custom program",
    "oneTime": "One-time"
   }
  },
  "notesEstate": {
   "label": "Property or service priorities"
  }
 },
 "moveInOut": {
  "moveType": {
   "label": "Move type",
   "options": {
    "moveIn": "Move-in",
    "moveOut": "Move-out",
    "both": "Both",
    "other": "Other"
   }
  },
  "moveDate": {
   "label": "Target date or window"
  },
  "emptyHome": {
   "label": "Will the home be empty of furnishings?",
   "options": {
    "empty": "Empty",
    "partial": "Partially furnished",
    "furnished": "Furnished"
   }
  },
  "notesMove": {
   "label": "Special instructions"
  }
 },
 "airbnbRental": {
  "turnsPerMonth": {
   "label": "Typical turnovers per month",
   "options": {
    "1-2": "1 – 2",
    "3-6": "3 – 6",
    "7plus": "7+",
    "seasonal": "Seasonal only"
   }
  },
  "linensLaundry": {
   "label": "Linens or laundry refresh needed?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "sometimes": "Sometimes"
   }
  },
  "restock": {
   "label": "Consumables restocking?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial / as needed"
   }
  },
  "notesAirbnb": {
   "label": "Listing notes"
  }
 },
 "medicalOffice": {
  "medicalSqft": {
   "label": "Approximate clinical / office square footage",
   "options": {
    "lt2500": "Under 2,500",
    "2500-6000": "2,500 – 6,000",
    "6000plus": "6,000+",
    "unsure": "Not sure"
   }
  },
  "examRooms": {
   "label": "Exam or treatment rooms to plan around",
   "options": {
    "0-3": "0 – 3",
    "4-8": "4 – 8",
    "9plus": "9+",
    "na": "N/A — admin only"
   }
  },
  "afterHoursAccess": {
   "label": "After-hours or weekend disinfecting access?",
   "options": {
    "yes": "Yes",
    "limited": "Limited windows",
    "no": "Business hours only",
    "unsure": "Not sure"
   }
  },
  "disinfectCadence": {
   "label": "Disinfection cadence needed",
   "options": {
    "daily": "Nightly / daily touch",
    "3x": "Several times weekly",
    "weekly": "Weekly",
    "custom": "Custom program"
   }
  },
  "daysPerWeek": {
   "label": "General cleaning days per week",
   "options": {
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    "custom": "Custom"
   }
  },
  "restrooms": {
   "label": "Patient or public restrooms in scope?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "limited": "Limited"
   }
  },
  "notesMedical": {
   "label": "Clinical or compliance notes"
  }
 },
 "retailHospitality": {
  "retailSqft": {
   "label": "Approximate customer-facing square footage",
   "options": {
    "lt1500": "Under 1,500",
    "1500-5000": "1,500 – 5,000",
    "5000plus": "5,000+",
    "unsure": "Not sure"
   }
  },
  "peakTraffic": {
   "label": "Peak customer traffic",
   "options": {
    "low": "Low",
    "moderate": "Moderate",
    "high": "High",
    "seasonal": "Highly seasonal"
   }
  },
  "storefrontGlass": {
   "label": "Showcase or storefront glass included?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial"
   }
  },
  "dayNight": {
   "label": "Preferred service window",
   "options": {
    "beforeOpen": "Before opening",
    "afterClose": "After closing",
    "offPeak": "Off-peak daytime",
    "flex": "Flexible"
   }
  },
  "notesRetail": {
   "label": "Brand or merchandising sensitivities"
  }
 },
 "hoaCommunity": {
  "hoaCommonSqft": {
   "label": "Approximate common-area square footage",
   "options": {
    "lt25000": "Under 25,000",
    "25000-80000": "25,000 – 80,000",
    "80000plus": "80,000+",
    "unsure": "Not sure"
   }
  },
  "amenityTypes": {
   "label": "Primary amenity mix",
   "options": {
    "pool": "Pool / fitness",
    "club": "Clubhouse",
    "gate": "Gated entries",
    "mixed": "Mixed / multiple",
    "other": "Other"
   }
  },
  "gateAccessModel": {
   "label": "Gate and vendor access model",
   "options": {
    "staffed": "Staffed gate",
    "code": "Code / call box",
    "open": "Open / unmanned",
    "mixed": "Varies"
   }
  },
  "hoaMeetingCadence": {
   "label": "Board walks or inspection cadence",
   "options": {
    "monthly": "Monthly",
    "quarterly": "Quarterly",
    "annual": "Annual / as needed",
    "unsure": "Not sure"
   }
  },
  "notesHoa": {
   "label": "Architectural or compliance notes"
  }
 },
 "commercialOffice": {
  "officeSize": {
   "label": "Office size",
   "options": {
    "lt2500": "Under 2,500 sq ft",
    "2500-10000": "2,500 – 10,000",
    "10000plus": "10,000+",
    "unsure": "Not sure"
   }
  },
  "employees": {
   "label": "Approximate headcount",
   "options": {
    "1-10": "1 – 10",
    "11-50": "11 – 50",
    "51-150": "51 – 150",
    "150plus": "150+",
    "unsure": "Not sure"
   }
  },
  "daysPerWeek": {
   "label": "Service days per week",
   "options": {
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    "custom": "Custom"
   }
  },
  "dayNight": {
   "label": "Day cleaning, night cleaning, or flexible?",
   "options": {
    "day": "Day",
    "night": "Night",
    "flex": "Flexible"
   }
  },
  "restrooms": {
   "label": "Public or shared restrooms to service?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "limited": "Limited"
   }
  },
  "trashService": {
   "label": "Central trash / recycling handling?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial"
   }
  },
  "multiSuite": {
   "label": "Multi-suite or single tenant?",
   "options": {
    "single": "Single suite",
    "multi": "Multi-suite",
    "unsure": "Unsure"
   }
  },
  "notesCommercial": {
   "label": "Operational notes"
  }
 },
 "facilityJanitorial": {
  "facilityType": {
   "label": "Facility type",
   "options": {
    "medical": "Medical / clinic",
    "retail": "Retail",
    "industrial": "Industrial / warehouse",
    "education": "Education",
    "hospitality": "Hospitality",
    "other": "Other"
   }
  },
  "facilitySqft": {
   "label": "Approximate square footage",
   "options": {
    "lt10000": "Under 10,000",
    "10000-50000": "10,000 – 50,000",
    "50000plus": "50,000+",
    "unsure": "Not sure"
   }
  },
  "floors": {
   "label": "Number of floors",
   "options": {
    "1": "1",
    "2": "2",
    "3": "3",
    "4plus": "4+",
    "unsure": "Not sure"
   }
  },
  "trafficLevel": {
   "label": "Daily traffic level",
   "options": {
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "veryHigh": "Very high"
   }
  },
  "currentProvider": {
   "label": "Current cleaning provider?",
   "options": {
    "none": "None",
    "inHouse": "In-house",
    "vendor": "Outside vendor",
    "unsure": "Unsure"
   }
  },
  "dayPorter": {
   "label": "Day porter or daytime touch-ups?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "maybe": "Maybe"
   }
  },
  "consumables": {
   "label": "Consumables stocking needed?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial"
   }
  },
  "notesFacility": {
   "label": "Facility notes"
  }
 },
 "postConstruction": {
  "cleanPhase": {
   "label": "Rough clean, final clean, or touch-up?",
   "options": {
    "rough": "Rough clean",
    "final": "Final clean",
    "touchup": "Touch-up",
    "unsure": "Not sure"
   }
  },
  "activeConstruction": {
   "label": "Is construction still active on site?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "windingDown": "Winding down"
   }
  },
  "builderOrOwner": {
   "label": "Are you the builder or the homeowner?",
   "options": {
    "builder": "Builder / GC",
    "homeowner": "Homeowner",
    "propertyMgr": "Property manager",
    "other": "Other"
   }
  },
  "constructionPhase": {
   "label": "Overall construction stage",
   "options": {
    "roughIn": "Rough-in / active trades",
    "drywallFinish": "Drywall & finishes",
    "fixtures": "Fixtures / detail",
    "punch": "Punch list",
    "turnover": "Turnover / close-out"
   }
  },
  "punchListStatus": {
   "label": "Punch-list status",
   "options": {
    "notStarted": "Not started",
    "open": "Open items",
    "mostlyDone": "Mostly complete",
    "complete": "Complete / accepted"
   }
  },
  "timelinePc": {
   "label": "Target completion or walk-through window"
  },
  "dustLevel": {
   "label": "Residual dust level",
   "options": {
    "light": "Light",
    "moderate": "Moderate",
    "heavy": "Heavy",
    "unsure": "Unsure"
   }
  },
  "stickersPaint": {
   "label": "Window stickers, paint, or adhesive removal?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial"
   }
  },
  "pcSqft": {
   "label": "Approximate square footage",
   "options": {
    "lt3000": "Under 3,000",
    "3000-6000": "3,000 – 6,000",
    "6000plus": "6,000+",
    "unsure": "Not sure"
   }
  },
  "notesPc": {
   "label": "Site notes"
  }
 },
 "windowCleaning": {
  "intExt": {
   "label": "Interior, exterior, or both?",
   "options": {
    "interior": "Interior",
    "exterior": "Exterior",
    "both": "Both",
    "unsure": "Not sure"
   }
  },
  "waterfront": {
   "label": "Waterfront or hard-to-reach glass?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Some areas"
   }
  },
  "stories": {
   "label": "Stories / levels with glass",
   "options": {
    "1": "1",
    "2": "2",
    "3": "3",
    "4plus": "4+",
    "unsure": "Not sure"
   }
  },
  "ladderAccess": {
   "label": "Ladder or lift access acceptable where required?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "discuss": "Prefer to discuss"
   }
  },
  "glassAmount": {
   "label": "Approximate amount of glass",
   "options": {
    "small": "Limited",
    "moderate": "Moderate",
    "extensive": "Extensive",
    "unsure": "Not sure"
   }
  },
  "screensTracks": {
   "label": "Screens and tracks included?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "partial": "Partial"
   }
  },
  "notesWindows": {
   "label": "Access or timing notes"
  }
 },
 "specializedAddons": {
  "addonFocus": {
   "label": "Primary add-on interest",
   "options": {
    "tile": "Tile & grout",
    "windows": "Windows / glass",
    "kitchen": "Kitchen detailing",
    "bedBath": "Bed & bath styling",
    "dishes": "Dishes / reset",
    "laundry": "Laundry / light organizing",
    "mixed": "Multiple / unsure"
   }
  },
  "pairedService": {
   "label": "Paired with a recurring or deep home clean?",
   "options": {
    "yes": "Yes",
    "no": "No",
    "unsure": "Not sure yet"
   }
  },
  "notesAddons": {
   "label": "Scope notes"
  }
 },
 "referral": {
  "fullName": {
   "label": "Your name"
  },
  "phone": {
   "label": "Your phone (or leave blank if email is better)"
  },
  "email": {
   "label": "Your email (or leave blank if phone is better)"
  },
  "referredName": {
   "label": "Who are you introducing?"
  },
  "referredPhone": {
   "label": "Their phone (optional if email is provided)"
  },
  "referredEmail": {
   "label": "Their email (optional if phone is provided)"
  },
  "referralType": {
   "label": "Referral type",
   "options": {
    "homeowner": "Homeowner",
    "realtor": "Realtor",
    "builder": "Builder / remodeler",
    "property_manager": "Property manager / HOA",
    "home_watch": "Home-watch professional",
    "interior_designer": "Interior designer",
    "commercial": "Commercial business"
   }
  },
  "referralPermission": {
   "label": "Do you have permission to share their contact details with Sparklean?",
   "options": {
    "yes": "Yes — I have a relationship and permission to introduce them",
    "no": "No"
   }
  },
  "notesReferral": {
   "label": "Optional note for our team"
  },
  "referralConsent": {
   "label": "Privacy confirmation",
   "options": {
    "agree": "I agree Sparklean may use these details to introduce and follow up",
    "disagree": "I do not agree"
   }
  }
 },
 "innerCircle": {
  "innerCadence": {
   "label": "Preferred recurring cadence",
   "options": {
    "weekly": "Weekly",
    "biweekly": "Every two weeks",
    "monthly": "Monthly",
    "custom": "Custom / to discuss",
    "unsure": "Not sure yet"
   }
  },
  "innerHomeProfile": {
   "label": "How would you describe the residence?",
   "options": {
    "singleFamily": "Single-family home",
    "condo": "Condo / high-rise",
    "estate": "Estate or large single-family",
    "other": "Other / prefer to discuss"
   }
  },
  "innerSeasonalPattern": {
   "label": "How is the home typically occupied?",
   "options": {
    "yearRound": "Year-round primary",
    "seasonal": "Seasonal (Gulf Coast)",
    "mixed": "Mixed / guests & travel",
    "preferDiscuss": "Prefer to discuss"
   }
  },
  "innerSparkleanHistory": {
   "label": "Have you worked with Sparklean before?",
   "options": {
    "notYet": "Not yet",
    "current": "Current recurring or occasional client",
    "past": "In the past",
    "preferNot": "Prefer not to say"
   }
  },
  "notesInnerCircle": {
   "label": "Anything we should understand about your household?"
  }
 }
};

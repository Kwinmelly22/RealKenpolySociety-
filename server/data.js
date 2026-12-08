// Verified academic departments and levels for Kenule Beeson Saro-Wiwa
// Polytechnic (KENPOLY), Bori, Rivers State.
export const SCHOOLS = [
  {
    school: 'School of Engineering Technology',
    departments: [
      'Civil Engineering Technology',
      'Mechanical Engineering Technology',
      'Electrical/Electronic Engineering Technology',
      'Computer Engineering Technology',
      'Agricultural Engineering Technology',
      'Mechatronics Engineering Technology',
      'Welding and Fabrication Technology',
      'Foundry Engineering Technology',
    ],
  },
  {
    school: 'School of Environmental Sciences',
    departments: [
      'Architectural Technology',
      'Building Technology',
      'Quantity Surveying',
      'Estate Management',
      'Urban and Regional Planning',
      'Surveying and Geoinformatics',
    ],
  },
  {
    school: 'School of Applied Sciences',
    departments: [
      'Computer Science',
      'Statistics',
      'Science Laboratory Technology',
      'Food Science Technology',
      'Biology',
      'Chemistry',
      'Physics with Electronics',
      'Mathematics',
    ],
  },
  {
    school: 'School of Management Sciences',
    departments: [
      'Accountancy',
      'Business Administration',
      'Marketing',
      'Office Technology and Management',
      'Public Administration',
      'Banking and Finance',
      'Insurance',
      'Human Resource Management',
    ],
  },
  {
    school: 'School of Communication and Information Technology',
    departments: [
      'Mass Communication',
      'Library and Information Science',
      'Information Technology',
    ],
  },
  {
    school: 'School of Agriculture',
    departments: [
      'Agricultural Technology',
      'Crop Science Technology',
      'Animal Production Technology',
      'Fisheries Technology',
      'Forestry Technology',
    ],
  },
  {
    school: 'School of Health Technology',
    departments: [
      'Environmental Health Technology',
      'Public Health Technology',
      'Nutrition and Dietetics',
    ],
  },
  {
    school: 'School of Arts and Social Sciences',
    departments: ['Legal Studies', 'Social Work', 'English and Literary Studies'],
  },
];

export const DEPARTMENTS = SCHOOLS.flatMap((group) => group.departments);

export const LEVELS = ['Pre-ND', 'ND1', 'ND2', 'IT/SIWES', 'HND1', 'HND2', 'Graduate'];

export const STORY_BACKGROUNDS = [
  '#0b6b3a',
  '#073b21',
  '#1d4ed8',
  '#b45309',
  '#7e22ce',
  '#be123c',
];

export const LANDMARK_CATEGORIES = ['Campus', 'Market', 'Health', 'Transport', 'Worship', 'School', 'Landmark'];

/**
 * Verified places inside Bori town, Khana LGA, Rivers State.
 * Every coordinate below was read from OpenStreetMap (ODbL) records for Bori,
 * not estimated. Anything that could not be confirmed in the map data is left
 * out rather than invented, and the owner can add verified places in-app.
 * The Kira campus of the polytechnic is deliberately excluded: this map covers
 * Bori only.
 */
export const LANDMARKS = [
  {
    name: 'Kenule Beeson Saro-Wiwa Polytechnic, Bori',
    category: 'Campus',
    description: 'Main polytechnic grounds in Bori town. Management Sciences and Engineering campuses sit within Bori.',
    lat: 4.6745,
    lng: 7.3668,
  },
  {
    name: 'Environmental Building',
    category: 'Campus',
    description: 'Polytechnic teaching building recorded in OpenStreetMap inside Bori.',
    lat: 4.6693885,
    lng: 7.3693862,
  },
  {
    name: 'Zonal Hospital, Bori',
    category: 'Health',
    description: 'Government zonal hospital serving Bori and Khana LGA.',
    lat: 4.673022,
    lng: 7.376511,
  },
  {
    name: 'Primary Health Centre, Yeghe',
    category: 'Health',
    description: 'Community primary health centre in Yeghe, Bori.',
    lat: 4.6919578,
    lng: 7.3425058,
  },
  {
    name: 'Nukpor Market Square',
    category: 'Market',
    description: 'Market square in Bori town.',
    lat: 4.68607,
    lng: 7.3445479,
  },
  {
    name: 'Nugbee Market Square',
    category: 'Market',
    description: 'Market square along the Bori market road.',
    lat: 4.6881095,
    lng: 7.3442486,
  },
  {
    name: 'Market Road',
    category: 'Transport',
    description: 'Main market road through Bori town centre.',
    lat: 4.6847605,
    lng: 7.344518,
  },
  {
    name: 'Nugbe Town Hall',
    category: 'Landmark',
    description: 'Community town hall in Nugbe, Bori.',
    lat: 4.6908494,
    lng: 7.3435692,
  },
  {
    name: 'St Johns Catholic Church, Yeghe',
    category: 'Worship',
    description: 'Catholic church in Yeghe, Bori.',
    lat: 4.6905774,
    lng: 7.3429999,
  },
  {
    name: 'St Peter Anglican Church',
    category: 'Worship',
    description: 'Anglican church in Bori.',
    lat: 4.6841432,
    lng: 7.3464567,
  },
  {
    name: 'New Apostolic Church',
    category: 'Worship',
    description: 'Church in Bori town.',
    lat: 4.6840669,
    lng: 7.3412206,
  },
  {
    name: 'Bua-Yeghe Community Secondary School',
    category: 'School',
    description: 'Community secondary school in Bua-Yeghe, Bori.',
    lat: 4.6811339,
    lng: 7.3447914,
  },
];

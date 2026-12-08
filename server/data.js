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

// Approximate positions around Bori town used by the Bori Map section.
// They are orientation points, not survey coordinates.
export const LANDMARKS = [
  {
    name: 'KENPOLY Main Gate',
    category: 'Campus',
    description:
      'The main entrance to Kenule Beeson Saro-Wiwa Polytechnic along the Bori–Kpor road. Meeting point for most society outings.',
    lat: 4.6757,
    lng: 7.3668,
  },
  {
    name: 'Senate Building',
    category: 'Campus',
    description:
      'Administrative heart of the polytechnic: admissions, exams and records, and the Rector’s office.',
    lat: 4.6765,
    lng: 7.3659,
  },
  {
    name: 'School of Engineering Complex',
    category: 'Campus',
    description: 'Workshops and lecture halls for engineering technology students.',
    lat: 4.6772,
    lng: 7.3671,
  },
  {
    name: 'School of Applied Sciences',
    category: 'Campus',
    description: 'Laboratories and classrooms for science and computer students.',
    lat: 4.6749,
    lng: 7.3662,
  },
  {
    name: 'KENPOLY Library',
    category: 'Campus',
    description: 'Main library and reading rooms. Quiet study spot during exams.',
    lat: 4.6761,
    lng: 7.3651,
  },
  {
    name: 'Students’ Union Building',
    category: 'Campus',
    description: 'SUG secretariat and the home of student society activities on campus.',
    lat: 4.6752,
    lng: 7.3678,
  },
  {
    name: 'KENPOLY Hostels',
    category: 'Campus',
    description: 'Male and female hostel blocks close to the academic area.',
    lat: 4.6738,
    lng: 7.365,
  },
  {
    name: 'Bori Main Market',
    category: 'Market',
    description: 'Everyday market for foodstuff, provisions and student essentials.',
    lat: 4.68,
    lng: 7.37,
  },
  {
    name: 'Bori Town Square',
    category: 'Landmark',
    description: 'Central town square near the palace of the Gbenemene Bori.',
    lat: 4.6789,
    lng: 7.3719,
  },
  {
    name: 'Bori General Hospital',
    category: 'Health',
    description: 'General hospital serving Bori town and neighbouring communities.',
    lat: 4.6741,
    lng: 7.3723,
  },
  {
    name: 'Bori Motor Park',
    category: 'Transport',
    description: 'Taxis and buses to Port Harcourt, Kpor, Nchia and other Ogoni communities.',
    lat: 4.6812,
    lng: 7.3688,
  },
  {
    name: 'Kpor Junction',
    category: 'Transport',
    description: 'Busy junction linking the campus road with the Bori–Kpor highway.',
    lat: 4.6777,
    lng: 7.3642,
  },
  {
    name: 'Ogoni Central Market Square',
    category: 'Food',
    description: 'Popular spot for food vendors, roasted plantain and evening hangouts.',
    lat: 4.6795,
    lng: 7.3695,
  },
  {
    name: 'St. Paul’s Parish, Bori',
    category: 'Worship',
    description: 'Church close to the town centre, active on Sundays and midweek.',
    lat: 4.6792,
    lng: 7.3704,
  },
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

/*
 * Builds js/data.js for the IPL 2025 Mega Auction.
 *   node tools/build-data.js
 *
 * Sources
 *   list2025.json    official 574-player auction list (number, name, country, base) – Times Now
 *   squads2025.json  final squads with price / Retained / Auction / RTM / role  – Olympics.com
 *   known-players.js hand-rated skill ratings + batting/bowling styles (game estimates)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const T = f => path.join(__dirname, f);

const list = JSON.parse(fs.readFileSync(T('list2025.json'), 'utf8'));
const squads = JSON.parse(fs.readFileSync(T('squads2025.json'), 'utf8'))
  .map(r => ({ ...r, name: r.name.replace(/<[^>]*>/g, '').trim() }))
  // Shanaka joined GT as an in-season replacement; he went unsold at the auction itself
  .filter(r => !['Dasun Shanaka', 'Tim Seifert'].includes(r.name)); // in-season replacements, unsold at the auction
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(T('known-players.js'), 'utf8') + ';this.RAW=RAW_PLAYERS;', ctx);
const KNOWN = ctx.RAW;

/* ---------- fixes to the scraped list ---------- */
for (const r of list) if (r[0] >= 49 && r[0] <= 61) r[3] = 30;      // garbled rows, all ₹30 L in the official list
list.push([185, 'Jaydev Unadkat', 'India', 100]);
list.push([575, 'Saurabh Netravalkar', 'USA', 30]);                   // late additions to the final list
list.push([576, 'Jofra Archer', 'England', 75]);
list.push([577, 'Hardik Tamore', 'India', 30]);
list.sort((a, b) => a[0] - b[0]);

/* ---------- name normalisation ---------- */
const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
const ALIAS = {
  mohammadshami: 'mohammedshami', mohammadsiraj: 'mohammedsiraj', syedkhaleelahmed: 'khaleelahmed',
  jakefrasermcgurk: 'jakefrasermcgurk', rasikhdar: 'rasikhsalamdar', vyshakvijaykumar: 'vijaykumarvyshak',
  kumarkartikeyasingh: 'kumarkartikeya', ksbharat: 'ksbharat', shahbazahamad: 'shahbazahmed', rsaikishore: 'saikishore',
  mohdarshadkhan: 'arshadkhan', gurnoorsinghbrar: 'gurnoorbrar', digveshsingh: 'digveshrathi', naveenulhaq: 'naveenulhaq',
  williamorourke: 'willorourke', lungisaningidi: 'lungingidi', manvanthkumarl: 'manvanthkumar', kunalrathore: 'kunalsinghrathore',
  swastikchhikara: 'swastikchikara', luvnithsisodia: 'lavneetsisodia', amghazanfar: 'allahghazanfar', mujeeburrahman: 'mujeeburrahman',
  quintondekock: 'quintondekock', fafduplessis: 'fafduplessis', rassievanderdussen: 'rassievanderdussen', candresiddarth: 'andresiddarth',
  anshulkamboj: 'anshulkamboj', ravichandransmaran: 'smaranravichandran', mitchowen: 'mitchellowen', venkatasatyanarayanapenmetsa: 'satyanarayanaraju',
  yudhvircharak: 'yudhvirsingh', manimaransiddharth: 'msiddharth',
  rajbawa: 'rajangadbawa', bevonjacobs: 'bevanjohnjacobs', suryashshedge: 'suryanshshedge', praveendubey: 'pravindubey',
  maheshtheekshana: 'maheeshtheekshana', bevonjohnjacobs: 'bevanjohnjacobs',
};
const key = s => { const k = norm(s); return ALIAS[k] || k; };

const COUNTRY = {
  India: 'IND', Australia: 'AUS', England: 'ENG', 'South Africa': 'SA', 'New Zealand': 'NZ', 'West Indies': 'WI',
  'Sri Lanka': 'SL', Afghanistan: 'AFG', Bangladesh: 'BAN', Zimbabwe: 'ZIM', Ireland: 'IRE', Scotland: 'SCO', USA: 'USA',
};

/* ---------- official set structure (by player number) ---------- */
const SET_STARTS = [
  [1, 'M1'], [7, 'M2'], [13, 'BA1'], [20, 'AL1'], [27, 'WK1'], [33, 'FA1'], [40, 'SP1'], [46, 'UBA1'], [53, 'UAL1'], [62, 'UWK1'],
  [69, 'UFA1'], [77, 'USP1'], [84, 'BA2'], [91, 'AL2'], [98, 'WK2'], [104, 'FA2'], [111, 'SP2'], [117, 'UBA2'], [125, 'UAL2'],
  [133, 'UWK2'], [140, 'UFA2'], [147, 'USP2'], [154, 'BA3'], [162, 'AL3'], [170, 'WK3'], [178, 'FA3'], [187, 'SP3'], [193, 'UBA3'],
  [201, 'UAL3'], [209, 'UWK3'], [216, 'UFA3'], [223, 'USP3'], [230, 'BA4'], [238, 'AL4'], [246, 'WK4'], [252, 'FA4'], [261, 'UBA4'],
  [269, 'UAL4'], [277, 'UWK4'], [284, 'UFA4'], [291, 'USP4'], [298, 'BA5'], [305, 'AL5'], [313, 'FA5'], [321, 'UBA5'], [329, 'UAL5'],
  [337, 'UWK5'], [344, 'UFA5'], [351, 'USP5'], [358, 'AL6'], [365, 'FA6'], [373, 'UBA6'], [380, 'UAL6'], [388, 'UWK6'], [395, 'UFA6'],
  [402, 'AL7'], [409, 'FA7'], [416, 'UBA7'], [422, 'UAL7'], [430, 'UFA7'], [437, 'AL8'], [444, 'FA8'], [451, 'UBA8'], [458, 'UAL8'],
  [465, 'UFA8'], [472, 'AL9'], [479, 'FA9'], [486, 'UBA9'], [492, 'UAL9'], [500, 'UFA9'], [507, 'AL10'], [513, 'FA10'], [520, 'UAL10'],
  [528, 'UFA10'], [535, 'UAL11'], [543, 'UAL12'], [552, 'UAL13'], [559, 'UAL14'], [567, 'UAL15'], [575, 'LATE'],
];
const setOf = n => { let s = 'M1'; for (const [st, c] of SET_STARTS) if (n >= st) s = c; return s; };
const ROLE_FROM_SET = { BA: 'BAT', AL: 'AR', WK: 'WK', FA: 'PACE', SP: 'SPIN' };

/* ---------- 2024 franchise (for retention pools + Right to Match) ---------- */
const PREV24 = {
  CSK: 'Ruturaj Gaikwad,MS Dhoni,Ravindra Jadeja,Shivam Dube,Matheesha Pathirana,Devon Conway,Rachin Ravindra,Daryl Mitchell,Ajinkya Rahane,Moeen Ali,Shardul Thakur,Deepak Chahar,Tushar Deshpande,Maheesh Theekshana,Mustafizur Rahman,Sameer Rizvi,Shaik Rasheed,Mukesh Choudhary,Simarjeet Singh,Prashant Solanki,Ajay Mandal,Nishant Sindhu,Avanish Aravelly,Rajvardhan Hangargekar,Richard Gleeson,Mitchell Santner',
  MI: 'Jasprit Bumrah,Suryakumar Yadav,Hardik Pandya,Rohit Sharma,Tilak Varma,Ishan Kishan,Tim David,Gerald Coetzee,Nuwan Thushara,Akash Madhwal,Piyush Chawla,Naman Dhir,Nehal Wadhera,Mohammad Nabi,Romario Shepherd,Dewald Brevis,Shreyas Gopal,Kumar Kartikeya,Arjun Tendulkar,Luke Wood,Anshul Kamboj,Shams Mulani,Vishnu Vinod,Harvik Desai,Shivalik Sharma,Jason Behrendorff,Dilshan Madushanka',
  RCB: 'Virat Kohli,Rajat Patidar,Yash Dayal,Faf du Plessis,Glenn Maxwell,Mohammed Siraj,Anuj Rawat,Will Jacks,Lockie Ferguson,Reece Topley,Alzarri Joseph,Karn Sharma,Mahipal Lomror,Akash Deep,Vijaykumar Vyshak,Swapnil Singh,Suyash Prabhudessai,Mayank Dagar,Tom Curran,Saurav Chauhan,Himanshu Sharma,Rajan Kumar,Manoj Bhandage',
  KKR: 'Rinku Singh,Varun Chakaravarthy,Sunil Narine,Andre Russell,Harshit Rana,Ramandeep Singh,Shreyas Iyer,Venkatesh Iyer,Phil Salt,Rahmanullah Gurbaz,Mitchell Starc,Nitish Rana,Vaibhav Arora,Angkrish Raghuvanshi,Manish Pandey,Suyash Sharma,Chetan Sakariya,Anukul Roy,Sherfane Rutherford,Gus Atkinson,Dushmantha Chameera,Allah Ghazanfar,KS Bharat,Sakib Hussain',
  SRH: 'Heinrich Klaasen,Pat Cummins,Abhishek Sharma,Travis Head,Nitish Kumar Reddy,Bhuvneshwar Kumar,T Natarajan,Aiden Markram,Washington Sundar,Shahbaz Ahmed,Mayank Markande,Abdul Samad,Rahul Tripathi,Glenn Phillips,Marco Jansen,Umran Malik,Jaydev Unadkat,Mayank Agarwal,Fazalhaq Farooqi,Upendra Singh Yadav,Sanvir Singh,Vijayakanth Viyaskanth,Akash Singh,Jhathavedh Subramanyan,Anmolpreet Singh,Wanindu Hasaranga',
  DC: 'Axar Patel,Kuldeep Yadav,Tristan Stubbs,Abishek Porel,Rishabh Pant,David Warner,Prithvi Shaw,Mitchell Marsh,Ishant Sharma,Khaleel Ahmed,Mukesh Kumar,Anrich Nortje,Jake Fraser-McGurk,Jhye Richardson,Kumar Kushagra,Ricky Bhui,Yash Dhull,Lalit Yadav,Sumit Kumar,Rasikh Salam Dar,Pravin Dubey,Vicky Ostwal,Swastik Chikara,Lizaad Williams,Shai Hope,Gulbadin Naib,Harry Brook',
  PBKS: 'Shashank Singh,Prabhsimran Singh,Arshdeep Singh,Sam Curran,Liam Livingstone,Jonny Bairstow,Kagiso Rabada,Harshal Patel,Rilee Rossouw,Jitesh Sharma,Rahul Chahar,Harpreet Brar,Nathan Ellis,Ashutosh Sharma,Atharva Taide,Sikandar Raza,Rishi Dhawan,Vidwath Kaverappa,Shivam Singh,Prince Choudhary,Tanay Thyagarajann,Vishwanath Pratap Singh',
  RR: 'Sanju Samson,Yashasvi Jaiswal,Riyan Parag,Dhruv Jurel,Shimron Hetmyer,Sandeep Sharma,Jos Buttler,Trent Boult,Yuzvendra Chahal,Ravichandran Ashwin,Avesh Khan,Prasidh Krishna,Rovman Powell,Shubham Dubey,Kuldeep Sen,Navdeep Saini,Tom Kohler-Cadmore,Donovan Ferreira,Kunal Singh Rathore,Abid Mushtaq,Keshav Maharaj,Nandre Burger,Tanush Kotian',
  GT: 'Rashid Khan,Shubman Gill,Sai Sudharsan,Rahul Tewatia,Shahrukh Khan,David Miller,Mohit Sharma,Umesh Yadav,Noor Ahmad,Sai Kishore,Spencer Johnson,Kane Williamson,Azmatullah Omarzai,Josh Little,Darshan Nalkande,Kartik Tyagi,Manav Suthar,Sushant Mishra,Abhinav Manohar,B R Sharath,Vijay Shankar,Jayant Yadav,Sandeep Warrier,Gurnoor Brar,Mohammed Shami',
  LSG: 'Nicholas Pooran,Ravi Bishnoi,Mayank Yadav,Mohsin Khan,Ayush Badoni,KL Rahul,Quinton de Kock,Marcus Stoinis,Krunal Pandya,Deepak Hooda,Naveen-ul-Haq,Yash Thakur,Shamar Joseph,Devdutt Padikkal,Ashton Turner,Kyle Mayers,Matt Henry,Arshin Kulkarni,Yudhvir Singh,M Siddharth,Prerak Mankad,Shivam Mavi,Arshad Khan,Krishnappa Gowtham',
};
const prev24 = {};
for (const [t, s] of Object.entries(PREV24)) for (const n of s.split(',')) prev24[key(n)] = t;

/* ---------- extra hand ratings for 2025-pool players not in known-players.js ---------- */
// name: [role, bat, bowl, style]
const EXTRA = {
  'Harry Brook': ['BAT', 84, 10, 'RHB'], 'David Warner': ['BAT', 77, 0, 'LHB'], 'Ravichandran Ashwin': ['SPIN', 50, 80, 'RHB · OB'],
  'Faf du Plessis': ['BAT', 79, 0, 'RHB'], 'Alex Carey': ['WK', 72, 0, 'LHB'], 'Adil Rashid': ['SPIN', 25, 80, 'RHB · LB'],
  'Keshav Maharaj': ['SPIN', 35, 76, 'RHB · SLA'], 'Moeen Ali': ['AR', 70, 70, 'LHB · OB'], 'James Vince': ['BAT', 72, 0, 'RHB'],
  'Sam Billings': ['WK', 70, 0, 'RHB'], 'Jordan Cox': ['WK', 70, 0, 'RHB'], 'Ben McDermott': ['WK', 70, 0, 'RHB'],
  'Kusal Perera': ['WK', 72, 0, 'LHB'], 'Josh Philippe': ['WK', 70, 0, 'RHB'], 'Tanveer Sangha': ['SPIN', 10, 70, 'RHB · LB'],
  'Tabraiz Shamsi': ['SPIN', 5, 78, 'RHB · SLC'], 'Jeffery Vandersay': ['SPIN', 25, 68, 'RHB · LB'], 'Zahir Khan': ['SPIN', 5, 68, 'LHB · SLC'],
  'Nqabayomzi Peter': ['SPIN', 10, 66, 'RHB · LB'], 'Mark Chapman': ['BAT', 72, 20, 'LHB'], 'Bhanuka Rajapaksa': ['BAT', 72, 0, 'LHB'],
  'Tom Curran': ['AR', 60, 72, 'RHB · RFM'], 'Krishnappa Gowtham': ['AR', 55, 66, 'RHB · OB'], 'Gulbadin Naib': ['AR', 64, 64, 'RHB · RM'],
  'Jayant Yadav': ['SPIN', 50, 66, 'RHB · OB'], 'Johnson Charles': ['WK', 70, 0, 'RHB'], 'Andre Fletcher': ['WK', 68, 0, 'RHB'],
  'Tom Latham': ['WK', 70, 0, 'LHB'], 'Ollie Pope': ['WK', 66, 0, 'RHB'], 'Kyle Verreynne': ['WK', 68, 0, 'RHB'],
  'Richard Gleeson': ['PACE', 5, 72, 'RHB · RF'], 'Lizaad Williams': ['PACE', 10, 70, 'LHB · RFM'], 'Luke Wood': ['PACE', 15, 72, 'LHB · LFM'],
  'Towhid Hridoy': ['BAT', 70, 0, 'RHB'], 'Mikyle Louis': ['BAT', 66, 0, 'RHB'], 'Harry Tector': ['BAT', 68, 20, 'RHB'],
  'Will Young': ['BAT', 70, 0, 'RHB'], 'Najibullah Zadran': ['BAT', 70, 0, 'LHB'], 'Ibrahim Zadran': ['BAT', 74, 0, 'RHB'],
  'Aaron Hardie': ['AR', 66, 66, 'RHB · RFM'], 'Jhye Richardson': ['PACE', 15, 74, 'RHB · RF'], 'Qais Ahmad': ['SPIN', 20, 72, 'RHB · LB'],
  'Charith Asalanka': ['BAT', 72, 40, 'LHB · OB'], 'Michael Bracewell': ['AR', 68, 72, 'LHB · OB'], 'Gudakesh Motie': ['SPIN', 25, 70, 'LHB · SLA'],
  'Daniel Mousley': ['AR', 62, 60, 'LHB · OB'], 'Dunith Wellalage': ['AR', 58, 70, 'LHB · SLA'], 'Ottneil Baartman': ['PACE', 5, 70, 'RHB · RFM'],
  'Dilshan Madushanka': ['PACE', 5, 72, 'RHB · LFM'], 'Adam Milne': ['PACE', 20, 72, 'RHB · RF'], 'Lungi Ngidi': ['PACE', 5, 76, 'RHB · RF'],
  'Sandeep Warrier': ['PACE', 5, 66, 'RHB · RFM'], 'Karim Janat': ['AR', 62, 64, 'RHB · RFM'], 'Jimmy Neesham': ['AR', 70, 66, 'LHB · RFM'],
  'Daniel Sams': ['AR', 60, 72, 'RHB · LFM'], 'William Sutherland': ['AR', 60, 62, 'RHB · RFM'], 'Taskin Ahmed': ['PACE', 10, 72, 'LHB · RF'],
  'Ben Dwarshuis': ['PACE', 30, 70, 'LHB · LFM'], 'Obed McCoy': ['PACE', 5, 70, 'LHB · LFM'], 'Riley Meredith': ['PACE', 5, 70, 'RHB · RF'],
  'Lance Morris': ['PACE', 5, 70, 'RHB · RF'], 'Olly Stone': ['PACE', 10, 68, 'RHB · RF'], 'Daniel Worrall': ['PACE', 10, 68, 'RHB · RFM'],
  'Zak Foulkes': ['PACE', 30, 64, 'RHB · RFM'], 'Chris Green': ['AR', 58, 68, 'RHB · OB'], 'Shakib Al Hasan': ['AR', 70, 76, 'LHB · SLA'],
  'Mehidy Hasan Miraz': ['AR', 62, 72, 'RHB · OB'], 'Wiaan Mulder': ['AR', 64, 66, 'RHB · RFM'], 'Dwaine Pretorius': ['AR', 62, 68, 'RHB · RFM'],
  'Shoriful Islam': ['PACE', 5, 70, 'LHB · LFM'], 'Tanzim Hasan Sakib': ['PACE', 15, 70, 'RHB · RFM'], 'Matthew Potts': ['PACE', 15, 70, 'RHB · RFM'],
  'Benjamin Sears': ['PACE', 5, 68, 'RHB · RF'], 'Tim Southee': ['PACE', 30, 74, 'RHB · RFM'], 'John Turner': ['PACE', 5, 66, 'RHB · RF'],
  'Ashton Agar': ['AR', 60, 70, 'LHB · SLA'], 'Roston Chase': ['AR', 62, 66, 'RHB · OB'], 'Junior Dala': ['PACE', 5, 66, 'RHB · RFM'],
  'Mahedi Hasan': ['SPIN', 40, 66, 'RHB · OB'], 'Nangeyalia Kharote': ['SPIN', 30, 64, 'LHB · SLA'], 'Dan Lawrence': ['BAT', 68, 30, 'RHB · OB'],
  'Nathan Smith': ['AR', 60, 66, 'RHB · RFM'], 'James Anderson': ['PACE', 5, 68, 'LHB · RFM'], 'Chris Jordan': ['PACE', 35, 72, 'RHB · RFM'],
  'Hasan Mahmud': ['PACE', 5, 68, 'RHB · RFM'], 'Tymal Mills': ['PACE', 5, 70, 'RHB · LF'], 'David Payne': ['PACE', 5, 66, 'RHB · LFM'],
  'Nahid Rana': ['PACE', 5, 70, 'RHB · RF'], 'Alick Athanaze': ['BAT', 64, 0, 'LHB'], 'Hilton Cartwright': ['AR', 64, 50, 'RHB · RM'],
  'Dominic Drakes': ['AR', 50, 66, 'LHB · LFM'], 'Daryn Dupavillon': ['PACE', 5, 64, 'RHB · RF'], 'Matthew Forde': ['PACE', 30, 66, 'RHB · RFM'],
  'Patrick Kruger': ['AR', 60, 60, 'RHB · RFM'], 'Lahiru Kumara': ['PACE', 5, 70, 'LHB · RF'], 'Michael Neser': ['PACE', 40, 70, 'RHB · RFM'],
  'Richard Ngarava': ['PACE', 5, 66, 'LHB · LFM'], 'Wayne Parnell': ['PACE', 40, 66, 'LHB · LFM'], 'Keemo Paul': ['AR', 50, 66, 'RHB · RFM'],
  'Odean Smith': ['AR', 55, 64, 'RHB · RF'], 'Andrew Tye': ['PACE', 20, 68, 'RHB · RFM'], 'Duan Jansen': ['PACE', 20, 60, 'RHB · LF'],
  'Ben Howell': ['AR', 55, 64, 'RHB · LB'], 'Saurabh Netravalkar': ['PACE', 5, 68, 'RHB · LFM'], 'Sediqullah Atal': ['BAT', 70, 0, 'LHB'],
  'Waqar Salamkheil': ['SPIN', 5, 70, 'RHB · SLC'], 'Vijayakanth Viyaskanth': ['SPIN', 10, 66, 'RHB · LB'], 'Unmukt Chand': ['BAT', 62, 0, 'RHB'],
  'Ali Khan': ['PACE', 5, 64, 'RHB · RF'], 'Brandon McMullen': ['AR', 58, 58, 'RHB · RM'], 'Joshua Brown': ['BAT', 64, 0, 'RHB'],
  'Oliver Davies': ['BAT', 60, 0, 'RHB'], 'Bevan John Jacobs': ['BAT', 60, 0, 'RHB'], 'Dushan Hemantha': ['AR', 50, 60, 'RHB · LB'],
  'Mahipal Lomror': ['AR', 66, 45, 'LHB · SLA'], 'Yash Dhull': ['BAT', 62, 0, 'RHB'], 'Piyush Chawla': ['SPIN', 30, 66, 'LHB · LB'],
  'Simarjeet Singh': ['PACE', 10, 64, 'RHB · RFM'], 'Upendra Singh Yadav': ['WK', 58, 0, 'RHB'], 'Vishnu Vinod': ['WK', 62, 0, 'RHB'],
  'Aryan Juyal': ['WK', 58, 0, 'RHB'], 'Nishant Sindhu': ['AR', 58, 55, 'LHB · SLA'], 'Utkarsh Singh': ['AR', 55, 55, 'LHB · OB'],
  'Andre Russell': ['AR', 74, 72, 'RHB · RF'], 'Corbin Bosch': ['AR', 58, 70, 'RHB · RFM'], 'Eshan Malinga': ['PACE', 5, 66, 'RHB · RFM'],
  'Jofra Archer': ['PACE', 30, 85, 'RHB · RF'], 'Sakib Hussain': ['PACE', 5, 60, 'RHB · RF'], 'Suyash Prabhudessai': ['BAT', 60, 20, 'RHB'],
  'Mayank Dagar': ['SPIN', 30, 62, 'RHB · SLA'], 'Saurav Chauhan': ['BAT', 60, 0, 'LHB'], 'Smaran Ravichandran': ['BAT', 62, 0, 'LHB'],
  'Vicky Ostwal': ['SPIN', 20, 60, 'RHB · SLA'], 'Prerak Mankad': ['AR', 56, 56, 'RHB · RM'], 'Pravin Dubey': ['SPIN', 20, 60, 'RHB · LB'],
  'Rishi Dhawan': ['AR', 55, 60, 'RHB · RM'], 'Prashant Solanki': ['SPIN', 10, 60, 'RHB · LB'], 'M Siddharth': ['SPIN', 5, 64, 'RHB · SLA'],
  'Narayan Jagadeesan': ['WK', 62, 0, 'RHB'], 'Shivam Singh': ['AR', 56, 54, 'RHB · OB'], 'Shaik Rasheed': ['BAT', 62, 0, 'RHB'],
};

/* ---------- real 2025 results ---------- */
const REAL = {};       // key -> {team, price, how}
const RETAINED = [];   // {name, team, price, capped}
for (const r of squads) {
  if (r.acq === 'Retained') RETAINED.push({ name: r.name, team: r.team, price: r.price, capped: !/uncapped/i.test(r.type), role: r.role });
  else if (r.acq === 'Auction' || r.acq === 'RTM') REAL[key(r.name)] = { team: r.team, price: r.price, how: r.acq === 'RTM' ? 'RTM' : 'AUC' };
}
// retained / bought players later replaced (they were dropped from the final squad tables)
const ADD_RET = [['Ruturaj Gaikwad', 'CSK', 1800, true], ['Mayank Yadav', 'LSG', 1100, true], ['Mohsin Khan', 'LSG', 400, false], ['Sandeep Sharma', 'RR', 400, false]];
for (const [name, team, price, capped] of ADD_RET) RETAINED.push({ name, team, price, capped });
const ADD_SOLD = [
  ['Allah Ghazanfar', 'MI', 480], ['Lizaad Williams', 'MI', 75], ['Vignesh Puthur', 'MI', 30], ['Will Jacks', 'MI', 525], ['Ryan Rickelton', 'MI', 100],
  ['Brydon Carse', 'SRH', 100], ['Adam Zampa', 'SRH', 240], ['Umran Malik', 'KKR', 75], ['Rovman Powell', 'KKR', 150],
  ['Gurjapneet Singh', 'CSK', 220], ['Vansh Bedi', 'CSK', 55], ['Glenn Phillips', 'GT', 200], ['Jos Buttler', 'GT', 1575], ['Glenn Maxwell', 'PBKS', 420],
  ['Lockie Ferguson', 'PBKS', 200], ['Harry Brook', 'DC', 625], ['Jake Fraser-McGurk', 'DC', 900, 'RTM'], ['Devdutt Padikkal', 'RCB', 200],
  ['Lungi Ngidi', 'RCB', 100], ['Jacob Bethell', 'RCB', 260], ['Nitish Rana', 'RR', 420],
];
for (const [n, team, price, how] of ADD_SOLD) if (!REAL[key(n)]) REAL[key(n)] = { team, price, how: how || 'AUC' };

/* ---------- assemble ---------- */
const knownBy = {};
for (const k of KNOWN) knownBy[key(k.name)] = k;
const extraBy = {};
for (const [n, v] of Object.entries(EXTRA)) extraBy[key(n)] = v;

function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
function genRatings(role, base, capped, name) {
  const tbl = { 200: 76, 150: 74, 125: 72, 100: 70, 75: 67, 50: 63, 40: 62, 30: 58 };
  let r = (tbl[base] || 58) + (capped ? 0 : -2) + Math.round((hash(name) - 0.5) * 8);
  r = Math.max(48, Math.min(80, r));
  const low = 8 + Math.round(hash(name + 'x') * 22);
  if (role === 'BAT' || role === 'WK') return [r, role === 'WK' ? 0 : low];
  if (role === 'PACE' || role === 'SPIN') return [low, r];
  return [r - 5, r - 4];
}

const players = [];
const seen = new Set();
const claimed = new Set();
function make(name, country, base, no, set, extra) {
  const k = key(name);
  const kn = knownBy[k], ex = extraBy[k];
  const setRole = ROLE_FROM_SET[set.replace(/^U/, '').replace(/\d+$/, '')];
  let role, bat, bowl, style;
  if (ex) [role, bat, bowl, style] = ex;
  else if (kn) ({ role, bat, bowl, style } = kn);
  else { role = setRole || 'AR'; [bat, bowl] = genRatings(role, base, extra.capped, name); style = ''; }
  return {
    no, name, country, role, base, set, capped: extra.capped, bat, bowl, style: style || '',
    prev: prev24[k] || '', real: extra.real || null,
  };
}
for (const [no, name, cn, base] of list) {
  const country = COUNTRY[cn] || cn;
  const set = setOf(no);
  const capped = country === 'IND' ? base >= 75 : base > 50;
  const real = (!claimed.has(key(name)) && REAL[key(name)]) || { team: '', price: 0, how: 'UNSOLD' };
  if (REAL[key(name)]) claimed.add(key(name));
  players.push(make(name, country, base, no, set, { capped, real }));
  seen.add(key(name));
}
// retained players
const retained = [];
for (const r of RETAINED) {
  const kn = knownBy[key(r.name)];
  const country = kn ? kn.country : 'IND';
  const p = make(r.name, country, 0, 0, 'RET', { capped: r.capped, real: { team: r.team, price: r.price, how: 'RET' } });
  p.prev = r.team; p.retained = r.team; p.retPrice = r.price;
  if (!kn && !extraBy[key(r.name)]) console.warn('no ratings for retained', r.name);
  retained.push(p);
}
const unmatchedReal = Object.keys(REAL).filter(k => !seen.has(k));
if (unmatchedReal.length) console.warn('real results not matched to list:', unmatchedReal.join(', '));

const all = [...retained, ...players];
const out = `'use strict';
/* GENERATED by tools/build-data.js – IPL 2025 Mega Auction (do not edit by hand; edit the build script).
 *
 * Sources: official 574-player final auction list (+3 late additions), official retentions,
 * and final squads/prices (Retained / Auction / RTM). Skill ratings (bat/bowl) and batting/bowling
 * styles are game estimates. prev = 2024 franchise (used for retention pools and RTM).
 */
const TEAMS = ${JSON.stringify(ctx.TEAMS || [], null, 0)};
`;
// TEAMS/COUNTRIES are top-level consts in known-players.js; pull them via regex
const src = fs.readFileSync(T('known-players.js'), 'utf8');
const teamsSrc = src.slice(src.indexOf('const TEAMS'), src.indexOf('];', src.indexOf('const TEAMS')) + 2);
const head = `'use strict';
/* GENERATED by tools/build-data.js – IPL 2025 Mega Auction. Edit the build script, not this file.
 * Sources: official 574-player final auction list (+3 late additions), official retentions,
 * final squads & prices (Retained / Auction / RTM). bat/bowl ratings and styles are game estimates.
 * prev = 2024 franchise (used for the retention pool and Right to Match).
 */
${teamsSrc}

const TEAM_CITY = { CSK: 'Chennai', MI: 'Mumbai', RCB: 'Bengaluru', KKR: 'Kolkata', SRH: 'Hyderabad', DC: 'Delhi', PBKS: 'Punjab', RR: 'Rajasthan', GT: 'Gujarat', LSG: 'Lucknow' };

const COUNTRIES = { IND: 'India', AUS: 'Australia', ENG: 'England', SA: 'South Africa', NZ: 'New Zealand', WI: 'West Indies', SL: 'Sri Lanka', AFG: 'Afghanistan', BAN: 'Bangladesh', ZIM: 'Zimbabwe', IRE: 'Ireland', SCO: 'Scotland', USA: 'USA' };

const SET_NAMES = { M: 'Marquee', BA: 'Capped Batters', AL: 'Capped All-rounders', WK: 'Capped Wicket-keepers', FA: 'Capped Fast Bowlers', SP: 'Capped Spinners',
  UBA: 'Uncapped Batters', UAL: 'Uncapped All-rounders', UWK: 'Uncapped Wicket-keepers', UFA: 'Uncapped Fast Bowlers', USP: 'Uncapped Spinners', LATE: 'Late Additions' };

const RAW_PLAYERS = [
${all.map(p => '  ' + JSON.stringify(p)).join(',\n')}
];
`;
fs.writeFileSync(path.join(__dirname, '..', 'js', 'data.js'), head);
console.log('auction list', players.length, 'retained', retained.length, 'real sold', players.filter(p => p.real.how !== 'UNSOLD').length,
  'unknown-rated', players.filter(p => !knownBy[key(p.name)] && !extraBy[key(p.name)]).length);

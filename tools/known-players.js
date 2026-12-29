'use strict';
/*
 * Franchises and the player pool.
 *
 * prev  = franchise the player was with in the most recent season (used for
 *         retentions and Right-to-Match). "" = not attached to any franchise.
 * base  = base price in lakhs (must be one of the official base-price slabs).
 * capped= 1 if the player has played international cricket (see RULES.md for
 *         the 5-year rule that makes long-retired Indian players "uncapped").
 * bat / bowl = game skill ratings (0-99). These are game estimates, NOT
 *         official numbers.
 */

const TEAMS = [
  { id: 'CSK',  name: 'Chennai Super Kings',          color: '#F9CD05', ink: '#0B2A6B' },
  { id: 'MI',   name: 'Mumbai Indians',               color: '#004BA0', ink: '#FFFFFF' },
  { id: 'RCB',  name: 'Royal Challengers Bengaluru',  color: '#C8102E', ink: '#FFFFFF' },
  { id: 'KKR',  name: 'Kolkata Knight Riders',        color: '#3A225D', ink: '#F2C14E' },
  { id: 'SRH',  name: 'Sunrisers Hyderabad',          color: '#F26522', ink: '#111111' },
  { id: 'DC',   name: 'Delhi Capitals',               color: '#17479E', ink: '#FFFFFF' },
  { id: 'PBKS', name: 'Punjab Kings',                 color: '#DD1F2D', ink: '#FFFFFF' },
  { id: 'RR',   name: 'Rajasthan Royals',             color: '#E4007C', ink: '#FFFFFF' },
  { id: 'GT',   name: 'Gujarat Titans',               color: '#1C2C5B', ink: '#D9B35B' },
  { id: 'LSG',  name: 'Lucknow Super Giants',         color: '#1D7FD6', ink: '#FFFFFF' },
];

const COUNTRIES = {
  IND: 'India', AUS: 'Australia', ENG: 'England', SA: 'South Africa', NZ: 'New Zealand',
  WI: 'West Indies', SL: 'Sri Lanka', AFG: 'Afghanistan', BAN: 'Bangladesh',
  ZIM: 'Zimbabwe', IRE: 'Ireland',
};

const RAW_PLAYERS = [];
function R(name, country, role, prev, base, capped, bat, bowl, style) {
  RAW_PLAYERS.push({ name, country, role, prev, base, capped: !!capped, bat, bowl, style: style || '' });
}

// ---------------- CSK ----------------
R('Ruturaj Gaikwad','IND','BAT','CSK',200,1,86,10,'RHB');
R('MS Dhoni','IND','WK','CSK',50,0,72,0,'RHB');
R('Sanju Samson','IND','WK','CSK',200,1,87,0,'RHB');
R('Shivam Dube','IND','AR','CSK',200,1,83,45,'LHB · RM');
R('Ayush Mhatre','IND','BAT','CSK',30,0,74,20,'RHB · OB');
R('Dewald Brevis','SA','BAT','CSK',150,1,80,20,'RHB · LB');
R('Noor Ahmad','AFG','SPIN','CSK',200,1,15,85,'RHB · SLC');
R('Khaleel Ahmed','IND','PACE','CSK',200,1,10,80,'RHB · LFM');
R('Anshul Kamboj','IND','PACE','CSK',100,1,35,76,'RHB · RFM');
R('Jamie Overton','ENG','AR','CSK',150,1,62,74,'RHB · RF');
R('Nathan Ellis','AUS','PACE','CSK',125,1,25,78,'RHB · RFM');
R('Matt Henry','NZ','PACE','CSK',200,1,25,80,'RHB · RFM');
R('Akeal Hosein','WI','SPIN','CSK',150,1,35,77,'LHB · SLA');
R('Rahul Chahar','IND','SPIN','CSK',100,1,20,75,'RHB · LB');
R('Sarfaraz Khan','IND','BAT','CSK',75,1,72,0,'RHB');
R('Matthew Short','AUS','AR','CSK',150,1,74,55,'RHB · OB');
R('Shreyas Gopal','IND','SPIN','CSK',30,0,45,66,'RHB · LB');
R('Gurjapneet Singh','IND','PACE','CSK',30,0,10,64,'RHB · LFM');
R('Urvil Patel','IND','WK','CSK',30,0,70,0,'RHB');
R('Prashant Veer','IND','AR','CSK',30,0,62,66,'LHB · SLA');
R('Kartik Sharma','IND','WK','CSK',30,0,70,0,'RHB');
R('Mukesh Choudhary','IND','PACE','CSK',30,0,10,64,'LHB · LFM');
R('Ramakrishna Ghosh','IND','AR','CSK',30,0,50,58,'RHB · RFM');

// ---------------- MI ----------------
R('Jasprit Bumrah','IND','PACE','MI',200,1,15,98,'RHB · RF');
R('Suryakumar Yadav','IND','BAT','MI',200,1,91,0,'RHB');
R('Hardik Pandya','IND','AR','MI',200,1,84,80,'RHB · RFM');
R('Rohit Sharma','IND','BAT','MI',200,1,84,0,'RHB');
R('Tilak Varma','IND','BAT','MI',200,1,85,30,'LHB · OB');
R('Trent Boult','NZ','PACE','MI',200,1,15,85,'RHB · LFM');
R('Deepak Chahar','IND','PACE','MI',150,1,40,77,'RHB · RM');
R('Will Jacks','ENG','AR','MI',200,1,82,62,'RHB · OB');
R('Ryan Rickelton','SA','WK','MI',150,1,80,0,'LHB');
R('Quinton de Kock','SA','WK','MI',200,1,82,0,'LHB');
R('Mitchell Santner','NZ','AR','MI',150,1,62,82,'LHB · SLA');
R('Shardul Thakur','IND','AR','MI',100,1,55,72,'RHB · RM');
R('Sherfane Rutherford','WI','BAT','MI',150,1,78,40,'LHB · RFM');
R('Corbin Bosch','SA','AR','MI',100,1,60,72,'RHB · RFM');
R('Allah Ghazanfar','AFG','SPIN','MI',100,1,15,78,'RHB · OB');
R('Mayank Markande','IND','SPIN','MI',50,1,20,68,'RHB · LB');
R('Naman Dhir','IND','AR','MI',30,0,72,40,'RHB · OB');
R('Robin Minz','IND','WK','MI',30,0,62,0,'LHB');
R('Ashwani Kumar','IND','PACE','MI',30,0,10,66,'LHB · LFM');
R('Raj Angad Bawa','IND','AR','MI',30,0,55,58,'LHB · RFM');

// ---------------- RCB ----------------
R('Virat Kohli','IND','BAT','RCB',200,1,94,10,'RHB');
R('Rajat Patidar','IND','BAT','RCB',200,1,82,0,'RHB');
R('Phil Salt','ENG','WK','RCB',200,1,88,0,'RHB');
R('Jitesh Sharma','IND','WK','RCB',100,1,76,0,'RHB');
R('Devdutt Padikkal','IND','BAT','RCB',100,1,77,0,'LHB');
R('Tim David','AUS','BAT','RCB',200,1,82,20,'RHB');
R('Krunal Pandya','IND','AR','RCB',150,1,66,78,'LHB · SLA');
R('Josh Hazlewood','AUS','PACE','RCB',200,1,10,90,'LHB · RFM');
R('Bhuvneshwar Kumar','IND','PACE','RCB',200,1,30,82,'RHB · RM');
R('Venkatesh Iyer','IND','AR','RCB',200,1,76,35,'LHB · RM');
R('Romario Shepherd','WI','AR','RCB',150,1,74,68,'RHB · RFM');
R('Jacob Bethell','ENG','AR','RCB',125,1,76,58,'LHB · SLA');
R('Nuwan Thushara','SL','PACE','RCB',100,1,5,74,'RHB · RFM');
R('Jacob Duffy','NZ','PACE','RCB',100,1,10,74,'RHB · RFM');
R('Yash Dayal','IND','PACE','RCB',30,0,10,74,'LHB · LFM');
R('Suyash Sharma','IND','SPIN','RCB',30,0,5,72,'RHB · LB');
R('Rasikh Salam Dar','IND','PACE','RCB',30,0,20,66,'RHB · RFM');
R('Swapnil Singh','IND','AR','RCB',30,0,45,62,'LHB · SLA');

// ---------------- KKR ----------------
R('Sunil Narine','WI','AR','KKR',200,1,76,90,'LHB · OB');
R('Varun Chakaravarthy','IND','SPIN','KKR',200,1,5,90,'RHB · LB');
R('Rinku Singh','IND','BAT','KKR',200,1,82,10,'LHB');
R('Harshit Rana','IND','PACE','KKR',150,1,40,77,'RHB · RF');
R('Ajinkya Rahane','IND','BAT','KKR',150,1,76,0,'RHB');
R('Cameron Green','AUS','AR','KKR',200,1,84,75,'RHB · RFM');
R('Matheesha Pathirana','SL','PACE','KKR',200,1,5,84,'RHB · RF');
R('Finn Allen','NZ','BAT','KKR',200,1,79,0,'RHB');
R('Rachin Ravindra','NZ','AR','KKR',150,1,80,62,'LHB · SLA');
R('Tim Seifert','NZ','WK','KKR',125,1,74,0,'RHB');
R('Rovman Powell','WI','BAT','KKR',150,1,74,30,'RHB · RM');
R('Ramandeep Singh','IND','AR','KKR',100,1,66,50,'RHB · RM');
R('Umran Malik','IND','PACE','KKR',75,1,5,66,'RHB · RF');
R('Manish Pandey','IND','BAT','KKR',75,1,66,0,'RHB');
R('Angkrish Raghuvanshi','IND','BAT','KKR',30,0,72,20,'RHB');
R('Vaibhav Arora','IND','PACE','KKR',30,0,15,73,'RHB · RFM');
R('Anukul Roy','IND','AR','KKR',30,0,48,62,'LHB · SLA');

// ---------------- SRH ----------------
R('Pat Cummins','AUS','PACE','SRH',200,1,55,88,'RHB · RF');
R('Travis Head','AUS','BAT','SRH',200,1,91,30,'LHB · OB');
R('Abhishek Sharma','IND','BAT','SRH',200,1,91,50,'LHB · SLA');
R('Heinrich Klaasen','SA','WK','SRH',200,1,92,0,'RHB');
R('Ishan Kishan','IND','WK','SRH',200,1,82,0,'LHB');
R('Nitish Kumar Reddy','IND','AR','SRH',150,1,74,62,'RHB · RM');
R('Harshal Patel','IND','PACE','SRH',150,1,40,80,'RHB · RM');
R('Liam Livingstone','ENG','AR','SRH',200,1,80,62,'RHB · LB');
R('Kamindu Mendis','SL','AR','SRH',100,1,72,55,'LHB · SLA/OB');
R('Brydon Carse','ENG','PACE','SRH',100,1,50,74,'RHB · RF');
R('Eshan Malinga','SL','PACE','SRH',75,1,5,72,'RHB · RFM');
R('Jaydev Unadkat','IND','PACE','SRH',75,1,15,70,'RHB · LM');
R('Aniket Verma','IND','BAT','SRH',30,0,72,0,'RHB');
R('Zeeshan Ansari','IND','SPIN','SRH',30,0,5,64,'RHB · LB');
R('Harsh Dubey','IND','SPIN','SRH',30,0,40,66,'LHB · SLA');
R('Jack Edwards','AUS','AR','SRH',75,0,64,66,'RHB · RFM');

// ---------------- DC ----------------
R('Axar Patel','IND','AR','DC',200,1,78,86,'LHB · SLA');
R('KL Rahul','IND','WK','DC',200,1,88,0,'RHB');
R('Kuldeep Yadav','IND','SPIN','DC',200,1,10,89,'LHB · SLC');
R('Mitchell Starc','AUS','PACE','DC',200,1,30,87,'LHB · LF');
R('Tristan Stubbs','SA','WK','DC',200,1,82,20,'RHB');
R('David Miller','SA','BAT','DC',200,1,81,0,'LHB');
R('Ben Duckett','ENG','BAT','DC',200,1,78,0,'LHB');
R('Pathum Nissanka','SL','BAT','DC',100,1,77,0,'RHB');
R('Kyle Jamieson','NZ','PACE','DC',150,1,40,76,'RHB · RFM');
R('Dushmantha Chameera','SL','PACE','DC',100,1,15,74,'RHB · RF');
R('T Natarajan','IND','PACE','DC',100,1,5,74,'LHB · LFM');
R('Mukesh Kumar','IND','PACE','DC',100,1,5,72,'RHB · RFM');
R('Karun Nair','IND','BAT','DC',75,1,72,0,'RHB');
R('Nitish Rana','IND','BAT','DC',100,1,73,45,'LHB · OB');
R('Abishek Porel','IND','WK','DC',30,0,74,0,'LHB');
R('Sameer Rizvi','IND','BAT','DC',30,0,70,0,'RHB');
R('Ashutosh Sharma','IND','BAT','DC',30,0,74,0,'RHB');
R('Vipraj Nigam','IND','SPIN','DC',30,0,50,70,'RHB · LB');
R('Auqib Nabi','IND','PACE','DC',30,0,40,72,'RHB · RFM');

// ---------------- PBKS ----------------
R('Shreyas Iyer','IND','BAT','PBKS',200,1,89,0,'RHB');
R('Arshdeep Singh','IND','PACE','PBKS',200,1,10,88,'LHB · LFM');
R('Yuzvendra Chahal','IND','SPIN','PBKS',200,1,5,84,'RHB · LB');
R('Marcus Stoinis','AUS','AR','PBKS',200,1,82,65,'RHB · RM');
R('Marco Jansen','SA','AR','PBKS',200,1,70,82,'RHB · LF');
R('Azmatullah Omarzai','AFG','AR','PBKS',150,1,72,76,'RHB · RFM');
R('Lockie Ferguson','NZ','PACE','PBKS',200,1,10,80,'RHB · RF');
R('Xavier Bartlett','AUS','PACE','PBKS',100,1,30,74,'RHB · RFM');
R('Mitchell Owen','AUS','AR','PBKS',100,1,76,50,'RHB · RM');
R('Cooper Connolly','AUS','AR','PBKS',100,1,70,62,'LHB · SLA');
R('Shashank Singh','IND','BAT','PBKS',30,0,77,20,'RHB');
R('Prabhsimran Singh','IND','WK','PBKS',30,0,79,0,'RHB');
R('Priyansh Arya','IND','BAT','PBKS',30,0,77,0,'LHB');
R('Nehal Wadhera','IND','BAT','PBKS',30,0,74,20,'LHB');
R('Harpreet Brar','IND','SPIN','PBKS',30,0,45,70,'LHB · SLA');
R('Vijaykumar Vyshak','IND','PACE','PBKS',30,0,10,68,'RHB · RFM');
R('Musheer Khan','IND','AR','PBKS',30,0,58,56,'RHB · SLA');
R('Suryansh Shedge','IND','AR','PBKS',30,0,60,52,'RHB · RM');

// ---------------- RR ----------------
R('Yashasvi Jaiswal','IND','BAT','RR',200,1,89,0,'LHB');
R('Riyan Parag','IND','BAT','RR',200,1,80,55,'RHB · OB');
R('Dhruv Jurel','IND','WK','RR',200,1,76,0,'RHB');
R('Shimron Hetmyer','WI','BAT','RR',200,1,79,0,'LHB');
R('Ravindra Jadeja','IND','AR','RR',200,1,78,84,'LHB · SLA');
R('Sam Curran','ENG','AR','RR',200,1,72,78,'LHB · LFM');
R('Jofra Archer','ENG','PACE','RR',200,1,30,85,'RHB · RF');
R('Ravi Bishnoi','IND','SPIN','RR',200,1,10,80,'RHB · LB');
R('Sandeep Sharma','IND','PACE','RR',100,1,5,76,'RHB · RM');
R('Tushar Deshpande','IND','PACE','RR',100,1,15,72,'LHB · RFM');
R('Nandre Burger','SA','PACE','RR',100,1,10,74,'LHB · LF');
R('Kwena Maphaka','SA','PACE','RR',75,1,5,70,'LHB · LF');
R('Donovan Ferreira','SA','BAT','RR',75,1,72,40,'RHB · OB');
R('Vaibhav Suryavanshi','IND','BAT','RR',30,0,80,0,'LHB');
R('Shubham Dubey','IND','BAT','RR',30,0,68,0,'LHB');
R('Yudhvir Singh','IND','PACE','RR',30,0,35,64,'RHB · RFM');

// ---------------- GT ----------------
R('Shubman Gill','IND','BAT','GT',200,1,90,0,'RHB');
R('Jos Buttler','ENG','WK','GT',200,1,90,0,'RHB');
R('Sai Sudharsan','IND','BAT','GT',200,1,88,0,'LHB');
R('Rashid Khan','AFG','SPIN','GT',200,1,60,88,'RHB · LB');
R('Mohammed Siraj','IND','PACE','GT',200,1,10,84,'RHB · RF');
R('Kagiso Rabada','SA','PACE','GT',200,1,30,85,'LHB · RF');
R('Prasidh Krishna','IND','PACE','GT',200,1,5,82,'RHB · RF');
R('Washington Sundar','IND','AR','GT',200,1,70,80,'LHB · OB');
R('Glenn Phillips','NZ','BAT','GT',200,1,76,55,'RHB · OB');
R('Jason Holder','WI','AR','GT',200,1,64,76,'RHB · RFM');
R('Sai Kishore','IND','SPIN','GT',100,1,30,76,'LHB · SLA');
R('Ishant Sharma','IND','PACE','GT',75,1,10,68,'RHB · RFM');
R('Rahul Tewatia','IND','AR','GT',30,0,72,50,'LHB · LB');
R('Shahrukh Khan','IND','BAT','GT',30,0,72,30,'RHB · OB');
R('Arshad Khan','IND','AR','GT',30,0,50,66,'LHB · LFM');
R('Kumar Kushagra','IND','WK','GT',30,0,62,0,'RHB');
R('Manav Suthar','IND','SPIN','GT',30,0,20,64,'LHB · SLA');
R('Gurnoor Brar','IND','PACE','GT',30,0,10,64,'LHB · RFM');

// ---------------- LSG ----------------
R('Rishabh Pant','IND','WK','LSG',200,1,86,0,'LHB');
R('Nicholas Pooran','WI','WK','LSG',200,1,90,0,'LHB');
R('Mitchell Marsh','AUS','AR','LSG',200,1,85,55,'RHB · RM');
R('Aiden Markram','SA','BAT','LSG',200,1,82,55,'RHB · OB');
R('Josh Inglis','AUS','WK','LSG',200,1,80,0,'RHB');
R('Mohammed Shami','IND','PACE','LSG',200,1,15,82,'RHB · RF');
R('Wanindu Hasaranga','SL','SPIN','LSG',200,1,55,82,'RHB · LB');
R('Anrich Nortje','SA','PACE','LSG',200,1,10,78,'RHB · RF');
R('Mayank Yadav','IND','PACE','LSG',150,1,5,78,'RHB · RF');
R('Avesh Khan','IND','PACE','LSG',150,1,15,76,'RHB · RFM');
R('Akash Deep','IND','PACE','LSG',100,1,25,74,'RHB · RFM');
R('Matthew Breetzke','SA','BAT','LSG',100,1,74,0,'RHB');
R('Shahbaz Ahmed','IND','AR','LSG',75,1,60,66,'LHB · SLA');
R('Ayush Badoni','IND','BAT','LSG',30,0,74,30,'RHB · OB');
R('Abdul Samad','IND','BAT','LSG',30,0,72,20,'RHB');
R('Mohsin Khan','IND','PACE','LSG',30,0,10,72,'LHB · LFM');
R('Digvesh Rathi','IND','SPIN','LSG',30,0,5,74,'RHB · LB');
R('Arjun Tendulkar','IND','PACE','LSG',30,0,40,58,'LHB · LFM');
R('Prince Yadav','IND','PACE','LSG',30,0,10,66,'RHB · RFM');
R('Himmat Singh','IND','BAT','LSG',30,0,62,0,'RHB');

// ---------------- Unattached (registered, no franchise) ----------------
R('Glenn Maxwell','AUS','AR','',200,1,76,66,'RHB · OB');
R('Devon Conway','NZ','BAT','',200,1,80,0,'LHB');
R('Daryl Mitchell','NZ','BAT','',200,1,80,45,'RHB · RM');
R('Jonny Bairstow','ENG','WK','',200,1,79,0,'RHB');
R('Jamie Smith','ENG','WK','',150,1,76,0,'RHB');
R('Steve Smith','AUS','BAT','',200,1,74,0,'RHB');
R('Rahmanullah Gurbaz','AFG','WK','',200,1,77,0,'RHB');
R('Jake Fraser-McGurk','AUS','BAT','',200,1,74,0,'RHB');
R('Kane Williamson','NZ','BAT','',200,1,75,0,'RHB');
R('Shai Hope','WI','WK','',125,1,77,0,'RHB');
R('Tom Banton','ENG','WK','',100,1,72,0,'RHB');
R('Kusal Mendis','SL','WK','',75,1,74,0,'RHB');
R('Litton Das','BAN','WK','',100,1,70,0,'RHB');
R('Rassie van der Dussen','SA','BAT','',150,1,72,0,'RHB');
R('Rilee Rossouw','SA','BAT','',150,1,72,0,'LHB');
R('Evin Lewis','WI','BAT','',150,1,72,0,'LHB');
R('Brandon King','WI','BAT','',100,1,72,0,'RHB');
R('Kyle Mayers','WI','AR','',150,1,72,56,'LHB · RM');
R('Sikandar Raza','ZIM','AR','',125,1,72,72,'RHB · OB');
R('Mohammad Nabi','AFG','AR','',150,1,60,70,'RHB · OB');
R('Dasun Shanaka','SL','AR','',75,1,64,60,'RHB · RM');
R('Adam Zampa','AUS','SPIN','',200,1,10,79,'RHB · LB');
R('Maheesh Theekshana','SL','SPIN','',200,1,15,78,'RHB · OB');
R('Mujeeb Ur Rahman','AFG','SPIN','',200,1,10,76,'RHB · OB');
R('Rishad Hossain','BAN','SPIN','',75,1,30,72,'RHB · LB');
R('Mustafizur Rahman','BAN','PACE','',200,1,5,78,'LHB · LFM');
R('Gerald Coetzee','SA','PACE','',150,1,30,74,'RHB · RF');
R('Spencer Johnson','AUS','PACE','',150,1,10,72,'LHB · LF');
R('Fazalhaq Farooqi','AFG','PACE','',150,1,5,75,'RHB · LFM');
R('Naveen-ul-Haq','AFG','PACE','',150,1,15,75,'RHB · RFM');
R('Alzarri Joseph','WI','PACE','',150,1,25,75,'RHB · RF');
R('Shamar Joseph','WI','PACE','',100,1,20,72,'LHB · RF');
R('Mark Wood','ENG','PACE','',200,1,15,76,'RHB · RF');
R('Gus Atkinson','ENG','PACE','',150,1,25,74,'RHB · RF');
R('Reece Topley','ENG','PACE','',100,1,5,72,'RHB · LFM');
R("Will O'Rourke",'NZ','PACE','',100,1,5,74,'RHB · RF');
R('Sean Abbott','AUS','PACE','',100,1,35,72,'RHB · RFM');
R('Jason Behrendorff','AUS','PACE','',100,1,5,72,'RHB · LFM');
R('Josh Little','IRE','PACE','',100,1,5,72,'RHB · LFM');
R('Blessing Muzarabani','ZIM','PACE','',75,1,5,72,'RHB · RFM');
R('Prithvi Shaw','IND','BAT','',75,1,68,0,'RHB');
R('Mayank Agarwal','IND','BAT','',75,1,68,0,'RHB');
R('Rahul Tripathi','IND','BAT','',75,1,68,0,'RHB');
R('Deepak Hooda','IND','AR','',75,1,66,50,'RHB · OB');
R('Vijay Shankar','IND','AR','',50,1,64,50,'RHB · RM');
R('Mohit Sharma','IND','PACE','',75,1,15,68,'RHB · RM');
R('Umesh Yadav','IND','PACE','',75,1,20,66,'RHB · RF');
R('Navdeep Saini','IND','PACE','',75,1,10,66,'RHB · RF');
R('Shivam Mavi','IND','PACE','',75,1,25,66,'RHB · RFM');
R('Chetan Sakariya','IND','PACE','',50,1,5,64,'LHB · LFM');
R('KS Bharat','IND','WK','',50,1,62,0,'RHB');
R('Kuldeep Sen','IND','PACE','',50,1,5,62,'RHB · RF');
R('Abhinav Manohar','IND','BAT','',30,0,66,0,'RHB');
R('Swastik Chikara','IND','BAT','',30,0,62,0,'RHB');
R('Atharva Taide','IND','BAT','',30,0,64,0,'LHB');
R('Anmolpreet Singh','IND','BAT','',30,0,64,0,'RHB');
R('Kumar Kartikeya','IND','SPIN','',30,0,10,64,'RHB · SLA');
R('Akash Madhwal','IND','PACE','',30,0,10,66,'RHB · RFM');
R('Yash Thakur','IND','PACE','',30,0,10,66,'RHB · RFM');
R('Kartik Tyagi','IND','PACE','',30,0,10,64,'RHB · RF');
R('Tanush Kotian','IND','AR','',30,0,52,64,'RHB · OB');
R('Arshin Kulkarni','IND','AR','',30,0,58,54,'RHB · RM');
R('Shams Mulani','IND','SPIN','',30,0,50,62,'LHB · SLA');
R('Lalit Yadav','IND','AR','',30,0,58,58,'RHB · OB');
R('Rajvardhan Hangargekar','IND','PACE','',30,0,40,60,'RHB · RFM');
R('Darshan Nalkande','IND','PACE','',30,0,25,60,'RHB · RFM');
R('Ricky Bhui','IND','WK','',30,0,60,0,'RHB');
R('Avanish Aravelly','IND','WK','',30,0,58,0,'LHB');
R('Karn Sharma','IND','SPIN','',50,1,30,64,'LHB · LB');
R('Shaik Rasheed','IND','BAT','',30,0,62,0,'RHB');
R('Andre Siddarth','IND','BAT','',30,0,60,0,'RHB');
R('Vansh Bedi','IND','WK','',30,0,58,0,'RHB');
R('Shivalik Sharma','IND','AR','',30,0,58,52,'LHB · SLA');
R('Sachin Baby','IND','BAT','',30,0,60,0,'LHB');
R('Yuvraj Chaudhary','IND','AR','',30,0,56,54,'LHB · SLA');
R('Harnoor Pannu','IND','BAT','',30,0,60,0,'LHB');
R('Manvanth Kumar','IND','AR','',30,0,54,56,'LHB · RFM');
R('Sanvir Singh','IND','AR','',30,0,55,55,'RHB · RM');
R('Kamlesh Nagarkoti','IND','PACE','',30,0,30,60,'RHB · RF');
R('Akash Singh','IND','PACE','',30,0,10,62,'RHB · LFM');
R('Vidwath Kaverappa','IND','PACE','',30,0,10,62,'RHB · RFM');
R('Mohit Rathee','IND','SPIN','',30,0,30,60,'RHB · LB');
R('Vignesh Puthur','IND','SPIN','',30,0,10,63,'RHB · SLC');
R('Satyanarayana Raju','IND','PACE','',30,0,10,60,'RHB · RFM');
R('Madhav Tiwari','IND','AR','',30,0,52,56,'RHB · RFM');
R('Manoj Bhandage','IND','AR','',30,0,56,50,'LHB · RM');
R('Ashok Sharma','IND','PACE','',30,0,10,61,'RHB · RF');
R('Mukhtar Hussain','IND','PACE','',30,0,10,58,'RHB · RFM');
R('Sumit Kumar','IND','AR','',30,0,52,56,'RHB · RM');
R('Kunal Singh Rathore','IND','WK','',30,0,58,0,'LHB');
R('Ajay Mandal','IND','AR','',30,0,50,56,'LHB · SLA');
R('Lavneet Sisodia','IND','WK','',30,0,56,0,'LHB');
R('Raghu Sharma','IND','SPIN','',30,0,10,60,'RHB · LB');

'use strict';
// First and family names by country, so a squad from Malaysia sounds Malaysian. Names only: a country never
// changes how good a player is. Combinations are random and do not point to real people.
const POOLS = {
  MALAY: ['Ahmad Aiman Amir Azlan Danial Faiz Farhan Hafiz Haziq Imran Irfan Izzat Khairul Luqman Nabil Syafiq Syahmi Zulkifli',
    'Abdullah Azman Bakar Daud Hamzah Hashim Ibrahim Idris Ismail Kamal Latif Mansor Osman Rahman Razak Salleh Yusof Zainal'],
  MALAYSIA_CN: ['Wei_Jie Jun_Hao Kah_Seng Zhi_Yang Yi_Xuan Kok_Leong',
    'Tan Lim Lee Wong Chong Ng Teoh Khoo'],
  MALAYSIA_IN: ['Arvin Dinesh Ganesh Kumar Prakash Vikram', 'Raj Nair Pillai Maniam Subramaniam Krishnan'],
  INDONESIA: ['Adi Agus Andi Bagus Bayu Budi Dimas Eko Fajar Galih Hendra Indra Joko Putra Rizky Teguh Wahyu Yoga',
    'Firmansyah Gunawan Hidayat Kurniawan Nugroho Permana Prasetyo Pratama Purnomo Santoso Saputra Setiawan Siregar Suryadi Susanto Wibowo Wijaya Yulianto'],
  THAI: ['Anan Arthit Chai Kasem Kittisak Krit Nattapong Niran Pong Somchai Sombat Tawan Thanakorn Wichai',
    'Boonmee Chaiyasit Inthara Jaidee Kaewkla Ngamdee Phromma Rattana Saetang Sawasdee Srisai Suksai Thongdee Wongsa'],
  VIETNAM: ['Anh Bao Cuong Dung Duc Hai Hieu Hoang Hung Khanh Long Minh Nam Phuc Quan Son Tuan Viet', 'Bui Dang Dinh Do Duong Ho Hoang Le Ly Ngo Nguyen Pham Phan Tran Truong Vo Vu'],
  FILIPINO: ['Angelo Carlo Christian Emmanuel Gabriel Jericho Jerome Joshua Marco Mark Nico Paolo Rafael Ramil',
    'Aquino Bautista Castillo Cruz Dela_Cruz Domingo Garcia Magsaysay Mendoza Navarro Ocampo Pascual Ramos Reyes Santos Villanueva'],
  KHMER: ['Bora Chan Dara Heng Kosal Makara Phirun Rith Sokha Sopheak Vannak Vibol', 'Chea Chhun Keo Kim Long Mao Meas Nhem Oum Pich Sok Sun'],
  BURMESE: ['Aung Htet Hein Kyaw Lwin Min Myo Naing Nyi Phyo Thiha Zaw', 'Aung Hlaing Htun Khine Lin Maung Moe Oo Soe Thein Tun Win'],
  CHINESE: ['Bo Chao Fei Hao Hong Jian Jie Jun Lei Long Ming Peng Qiang Tao Wei Yang Yong Zhen', 'Chen Deng Feng Gao Guo He Huang Li Lin Liu Luo Ma Sun Wang Wu Xu Yang Zhang Zhao Zhou'],
  JAPANESE: ['Daiki Daichi Haruto Hayato Hiroto Kaito Kenta Ren Riku Ryo Shota Sora Takumi Tsubasa Yuki Yuta', 'Abe Fujita Hayashi Inoue Ito Kato Kimura Kobayashi Mori Nakamura Ogawa Saito Sasaki Shimizu Suzuki Takahashi Tanaka Yamamoto'],
  KOREAN: ['Dong-hyun Do-yun Hyun-woo Jae-min Ji-ho Jin-woo Jun-seo Min-jun Sang-woo Seo-jun Sung-min Tae-yang Woo-jin Young-ho', 'Ahn Bae Choi Han Hwang Jang Jeong Kang Kim Kwon Lim Moon Oh Park Seo Shin Yoon'],
  INDIAN: ['Aditya Ajay Amit Anil Arjun Deepak Karan Manish Nikhil Rahul Rajesh Rohan Sandeep Suresh Varun Vijay', 'Bose Chatterjee Das Fernandes Ghosh Gupta Iyer Joshi Kumar Mehta Mishra Nair Patel Rao Reddy Sharma Singh Verma'],
  PAKISTANI: ['Adeel Asif Bilal Danish Faisal Hamza Hassan Imran Junaid Kamran Naveed Omar Shahid Tariq Usman Zeeshan', 'Ahmed Akhtar Ali Aslam Baig Butt Chaudhry Hussain Iqbal Khan Malik Mirza Qureshi Raza Sheikh Siddiqui'],
  BENGALI: ['Arif Fahim Habib Jahid Kamal Mahmud Masud Nasir Rafiq Rakib Rubel Sabbir Shakil Tanvir', 'Ahmed Alam Chowdhury Hasan Hossain Islam Karim Khan Mia Molla Rahman Sarker Talukder Uddin'],
  NEPALI: ['Anil Bikash Bishal Dipesh Kiran Nabin Prabin Rajan Roshan Sagar Sujan Suman', 'Adhikari Basnet Gurung Karki Lama Magar Rai Shrestha Sherpa Tamang Thapa'],
  SINHALA: ['Asanka Chamara Dilshan Kasun Lahiru Nuwan Pradeep Ruwan Sampath Tharindu Udara', 'Bandara Dissanayake Fernando Gunawardena Jayasinghe Perera Ranasinghe Rathnayake Silva Wickramasinghe'],
  ARABIC: ['Adel Ahmed Ali Amr Bilal Fahad Faisal Hamza Hassan Ibrahim Karim Khalid Mahmoud Nasser Omar Saad Tariq Yousef',
    'Al-Amiri Al-Farsi Al-Harbi Al-Khatib Al-Masri Al-Najjar Al-Qahtani Al-Shehri Aziz Fares Haddad Hamdan Mansour Saleh Shaheen Taha'],
  MAGHREB: ['Achraf Amine Anis Ayoub Bilal Hamza Ilyas Ismail Karim Mehdi Nabil Rachid Reda Sofiane Walid Yacine Younes',
    'Amrani Belkacem Benali Bennani Boudiaf Bouzid Chaouch El_Idrissi Fassi Haddadi Khelifi Mansouri Meziane Saidi Slimani Tazi Zerrouki'],
  PERSIAN: ['Ali Amir Arash Behnam Dariush Farhad Hamid Hossein Javad Kaveh Mehdi Milad Navid Reza Saeed Siavash', 'Ahmadi Bagheri Ebrahimi Ghasemi Hashemi Hosseini Jafari Karimi Moradi Mousavi Rahimi Rezaei Sadeghi Shirazi'],
  TURKISH: ['Ahmet Ali Arda Berk Burak Can Cem Emre Enes Hakan Kerem Mert Murat Okan Onur Serkan Umut Yusuf', 'Arslan Aydin Bulut Celik Demir Dogan Erdem Kaplan Kaya Kilic Koc Ozdemir Ozturk Polat Sahin Tekin Yildiz Yilmaz'],
  HEBREW: ['Adam Amit Ariel Eitan Gal Guy Ido Itay Noam Omer Ron Tal Yoav Yonatan', 'Avraham Azulay Ben-David Biton Cohen Dahan Friedman Gabay Katz Levi Mizrahi Peretz Shapiro'],
  CENTRAL_ASIA: ['Alisher Askar Aziz Bekzod Daniyar Islam Jasur Nurlan Otabek Rustam Sardor Temur Timur Ulugbek', 'Abdullaev Akhmetov Alimov Ismailov Karimov Khasanov Nazarov Rakhimov Saidov Sultanov Tashkentov Umarov Yusupov'],
  CAUCASUS: ['Aram Artur David Elvin Giorgi Hayk Irakli Levan Luka Narek Nika Rashad Tigran Tural Vagif', 'Aliyev Beridze Gelashvili Grigoryan Guliyev Hakobyan Harutyunyan Kapanadze Lomidze Mammadov Petrosyan Sargsyan'],
  ENGLISH: ['Alfie Ben Callum Charlie Connor Daniel Ethan George Harry Jack James Joe Josh Lewis Luke Oliver Ryan Sam Tom Will', 'Barnes Bennett Brooks Carter Clarke Cooper Davies Edwards Foster Green Harris Hughes Marshall Mitchell Palmer Parker Reed Turner Walker Wright'],
  SCOTTISH: ['Angus Cameron Craig Duncan Euan Ewan Finlay Fraser Greg Jamie Kyle Lewis Ross Scott', 'Campbell Douglas Ferguson Fraser Gordon Graham Hamilton MacDonald MacKenzie McLean Murray Reid Ross Stewart'],
  IRISH: ['Aidan Brendan Cian Conor Darragh Declan Eoin Finn Kieran Liam Niall Oisin Padraig Sean', 'Brennan Byrne Connolly Doyle Duffy Fitzgerald Gallagher Kelly Kennedy Lynch McCarthy Murphy Nolan O’Brien O’Connor O’Sullivan Walsh'],
  FRENCH: ['Adrien Alexandre Antoine Baptiste Clement Florian Gabriel Hugo Julien Lucas Mathis Maxime Nicolas Quentin Romain Theo Thomas Valentin', 'Bernard Blanc Bonnet Chevalier Dubois Durand Faure Fontaine Garnier Girard Lambert Laurent Lefevre Mercier Moreau Petit Rousseau Roux'],
  SPANISH: ['Adrian Alejandro Alvaro Andres Carlos Daniel Diego Fernando Hugo Ivan Javier Jorge Manuel Mario Pablo Raul Ruben Sergio', 'Alonso Blanco Castro Delgado Diaz Dominguez Fernandez Garcia Gil Gomez Herrera Iglesias Lopez Martin Molina Moreno Navarro Ortega Ruiz Vega'],
  LATIN: ['Agustin Alejandro Bruno Camilo Cristian Emiliano Facundo Felipe Franco Gonzalo Joaquin Juan Lautaro Leandro Mateo Matias Nicolas Santiago Sebastian Tomas', 'Acosta Aguilar Benitez Cabrera Cardozo Castillo Cordoba Espinoza Figueroa Flores Gimenez Gonzalez Medina Mendez Morales Pereyra Quiroga Rojas Salazar Sosa Vargas'],
  PORTUGUESE: ['Afonso Andre Bernardo Diogo Duarte Francisco Goncalo Guilherme Hugo Joao Miguel Nuno Pedro Rafael Ricardo Rui Tiago Tomas', 'Almeida Antunes Barbosa Carvalho Correia Costa Fonseca Lopes Marques Matos Mendes Moreira Nunes Pinto Ribeiro Rocha Teixeira Vieira'],
  BRAZILIAN: ['Anderson Bruno Caio Danilo Diego Eduardo Everton Fabio Felipe Gustavo Igor Leandro Lucas Marcelo Mateus Rafael Rodrigo Thiago Vitor Wesley', 'Almeida Alves Andrade Araujo Barros Batista Cardoso Dias Freitas Gomes Lima Machado Melo Moura Nascimento Oliveira Pereira Ramos Santos Souza'],
  ITALIAN: ['Alessandro Andrea Antonio Davide Domenico Edoardo Emanuele Enrico Federico Gabriele Giacomo Lorenzo Luca Marco Matteo Nicola Pietro Simone Stefano',
    'Barbieri Bianchi Bruno Caruso Colombo Conti Costa De_Luca Esposito Ferrari Fontana Gallo Greco Leone Longo Mancini Marino Moretti Ricci Romano Russo Villa'],
  GERMAN: ['Ben Daniel David Elias Fabian Felix Florian Jan Jonas Kai Lars Leon Lukas Maximilian Moritz Niklas Paul Philipp Simon Tim', 'Bauer Becker Brandt Fischer Frank Graf Hartmann Hoffmann Huber Keller Koch Kraus Lang Maier Richter Schmitt Schneider Schulz Vogel Wagner Weber Wolf'],
  DUTCH: ['Bram Daan Dirk Floris Gijs Jasper Jeroen Joost Koen Lars Luuk Maarten Niels Pieter Ruben Sander Sem Thijs Wouter',
    'Bakker Bos Brouwer de_Boer de_Groot de_Vries Dekker Hendriks Jansen Kok Kuiper Meijer Mulder Peters Smit van_Dam van_den_Berg Vermeer Visser Willems'],
  NORDIC: ['Anders Axel Emil Erik Filip Gustav Henrik Isak Jakob Johan Kasper Lars Magnus Mikkel Nils Oskar Rasmus Sander Simon Viktor', 'Andersen Andersson Berg Bergstrom Christensen Dahl Eriksen Hansen Holm Jensen Johansen Karlsson Larsen Lindberg Lund Nielsen Nilsson Olsen Pedersen Strand'],
  FINNISH: ['Aleksi Antti Eetu Jari Joonas Juho Lauri Matti Mikko Niko Olli Onni Rasmus Teemu Tuomas Ville', 'Hakkinen Heikkinen Jarvinen Koskinen Laine Lehtonen Makinen Nieminen Rantanen Salminen Virtanen'],
  BALTIC: ['Andres Arturs Edgars Janis Karlis Kristjan Lukas Martin Mantas Marius Rihards Roberts Tomas Vytautas', 'Balodis Berzins Jankauskas Kalnins Kask Kazlauskas Liepins Ozols Petrauskas Rebane Saar Stankevicius Tamm Vitols'],
  RUSSIAN: ['Aleksandr Aleksei Anton Artem Denis Dmitri Egor Ivan Kirill Maksim Nikita Oleg Pavel Roman Sergei Vadim', 'Baranov Belov Fedorov Gusev Kozlov Kuznetsov Lebedev Morozov Novikov Orlov Pavlov Popov Romanov Smirnov Sokolov Volkov'],
  UKRAINIAN: ['Andriy Artem Bohdan Denys Dmytro Ihor Maksym Mykola Oleh Oleksandr Roman Serhiy Taras Vadym Yaroslav', 'Bondarenko Boyko Hrytsenko Koval Kovalenko Kravchenko Lysenko Marchenko Melnyk Moroz Petrenko Savchenko Tkachenko'],
  POLISH: ['Adrian Bartosz Damian Dawid Filip Jakub Kacper Kamil Krzysztof Lukasz Maciej Marcin Mateusz Michal Patryk Pawel Piotr Szymon', 'Dabrowski Gorski Jankowski Kaminski Kowalczyk Kowalski Krawczyk Mazur Nowak Pawlak Sikora Wisniewski Wojcik Wozniak Zajac Zielinski'],
  CZECH: ['Adam Daniel David Filip Jakub Jan Jiri Lukas Marek Martin Matej Michal Ondrej Pavel Petr Tomas Vojtech', 'Benes Cerny Dvorak Fiala Hajek Horak Kovar Kral Marek Novak Novotny Pokorny Prochazka Svoboda Urban Vesely Zeman'],
  HUNGARIAN: ['Adam Attila Balazs Bence Daniel Gabor Gergo Laszlo Mate Peter Tamas Zoltan Zsolt', 'Balogh Farkas Horvath Kiss Kovacs Lakatos Molnar Nagy Nemeth Papp Szabo Toth Varga'],
  BALKAN: ['Aleksandar Ante Bojan Damir Dejan Dragan Filip Goran Ivan Josip Luka Marko Milan Nemanja Nikola Petar Stefan Vedran', 'Babic Blazevic Horvat Ilic Jovanovic Juric Knezevic Kovacevic Lukic Maric Markovic Matic Nikolic Novak Pavlovic Petrovic Popovic Stojanovic'],
  BULGARIAN: ['Aleksandar Boris Daniel Dimitar Georgi Hristo Ivaylo Kiril Martin Nikolay Petar Plamen Stefan Todor', 'Angelov Dimitrov Georgiev Hristov Ivanov Kolev Marinov Nikolov Petkov Stoyanov Todorov Vasilev'],
  ALBANIAN: ['Ardit Arben Besart Dritan Elvis Endrit Ermal Fatos Kledi Klodian Lorik Valon', 'Berisha Dervishi Gashi Hoxha Krasniqi Kola Leka Marku Prifti Rama Shehu Zeqiri'],
  ROMANIAN: ['Adrian Alexandru Andrei Bogdan Catalin Cristian Dan Florin Gabriel Ionut Mihai Radu Razvan Stefan Vlad', 'Constantin Dobre Dumitru Florea Georgescu Ionescu Marin Matei Munteanu Nistor Popa Radu Rusu Stan Stoica'],
  GREEK: ['Alexandros Andreas Christos Dimitris Giannis Giorgos Kostas Manolis Michalis Nikos Panagiotis Petros Stelios Thanasis Vasilis', 'Alexiou Angelopoulos Christou Dimitriou Georgiou Ioannou Karagiannis Makris Nikolaou Papadakis Papadopoulos Pappas Vlachos'],
  WEST_AFRICA: ['Abdoulaye Adama Amadou Boubacar Cheikh Ibrahima Idrissa Ismaila Lamine Mamadou Modou Moussa Omar Oumar Ousmane Souleymane Youssouf', 'Ba Bah Barry Camara Cisse Coulibaly Diallo Diarra Diop Fall Gueye Kone Ndiaye Sall Sarr Sow Sylla Toure Traore'],
  NIGERIAN: ['Ademola Chidi Chinedu Emeka Femi Ibrahim Ifeanyi Kelechi Kunle Obinna Olamide Samuel Segun Tobi Tunde Uche Victor Wale', 'Abubakar Adebayo Adeyemi Afolabi Balogun Bello Chukwu Eze Ibe Lawal Musa Nwankwo Obi Ogunleye Okafor Okeke Okonkwo Oladipo'],
  GHANAIAN: ['Abdul Daniel Emmanuel Isaac Kofi Kojo Kwabena Kwadwo Kwaku Kwame Kwasi Mohammed Nana Prince Yaw', 'Acheampong Adjei Agyemang Amoah Ansah Appiah Asante Boakye Boateng Frimpong Mensah Nyarko Osei Owusu Quaye Sarpong'],
  EAST_AFRICA: ['Allan Brian Collins Daniel David Dennis Emmanuel Ibrahim Juma Kevin Moses Rashid Salim Samuel Victor', 'Achieng Kamau Kariuki Kimani Kiprop Makori Mutua Mwangi Mwinyi Njoroge Ochieng Odhiambo Okello Omondi Otieno Wanjala'],
  HORN: ['Abdi Abel Biniam Dawit Getachew Hassan Henok Mohamed Mulugeta Robel Samuel Tesfaye Yared Yonas', 'Abebe Ali Bekele Farah Gebre Girma Haile Hassan Kebede Osman Tadesse Tekle Tesfay Warsame Wolde'],
  CENTRAL_AFRICA: ['Arnaud Cedric Christian Didier Dieudonne Fabrice Gael Herve Jean Joel Landry Patrick Serge Yannick', 'Ateba Bongo Ekambi Ilunga Kabongo Kalala Kasongo Mbala Mbemba Mukendi Ndongo Ngoma Nkoulou Nsimba Tchamba Tshimanga'],
  SOUTHERN_AFRICA: ['Bongani Kabelo Lebo Lungelo Mandla Nkosi Sipho Siyabonga Tendai Thabo Themba Tinashe Tshepo Vusi', 'Banda Dlamini Dube Khumalo Mabaso Mahlangu Maseko Moyo Mthembu Ncube Ndlovu Nkosi Phiri Sibanda Sithole Zulu Zwane'],
  MALAGASY: ['Andry Hery Faly Jean Lanto Mamy Njaka Rado Solofo Tiana Toky', 'Andria Rabe Rakoto Randria Rasoa Ratsima Razafy'],
  CARIBBEAN: ['Andre Damion Dwayne Jamal Javon Jermaine Kemar Kevon Leon Marlon Omar Ricardo Romario Shaun Tyrone', 'Alexander Bailey Baptiste Brown Campbell Charles Francis Gordon Grant Henry Joseph Lewis Morgan Phillip Powell Samuels Thomas Williams'],
  HAITIAN: ['Emmanuel Frantz Jean Jeff Jimmy Kervens Ricardo Steeven Wilson Woody', 'Baptiste Cadet Charles Desir Francois Jean Joseph Louis Pierre Saint-Louis'],
  PACIFIC: ['Ioane Isikeli Jone Manu Semi Sione Tama Tevita Tomasi Viliame', 'Faleolo Fonoti Kaumatule Leota Mataele Naivalu Tuilagi Tupou Vakatawa Waqa'],
};
const BY_COUNTRY = {
  MALAY: 'BN', INDONESIA: 'ID TL', THAI: 'TH LA', VIETNAM: 'VN', FILIPINO: 'PH', KHMER: 'KH', BURMESE: 'MM', CHINESE: 'CN HK MO TW SG', JAPANESE: 'JP', KOREAN: 'KR KP',
  INDIAN: 'IN MV', PAKISTANI: 'PK AF', BENGALI: 'BD', NEPALI: 'NP BT', SINHALA: 'LK', ARABIC: 'SA AE QA KW BH OM YE JO LB SY IQ PS EG SD LY', MAGHREB: 'MA DZ TN MR EH',
  PERSIAN: 'IR TJ', TURKISH: 'TR', HEBREW: 'IL', CENTRAL_ASIA: 'UZ KZ KG TM MN', CAUCASUS: 'GE AM AZ', SCOTTISH: 'FK SH', IRISH: 'IE IM',
  FRENCH: 'FR MC LU RE YT GP MQ GF PM BL MF WF NC', SPANISH: 'ES AD', LATIN: 'AR UY PY CL BO PE EC CO VE MX GT HN SV NI CR PA CU DO PR GQ',
  PORTUGUESE: 'PT', BRAZILIAN: 'BR AO MZ CV GW ST', ITALIAN: 'IT SM VA MT', GERMAN: 'DE AT CH LI', DUTCH: 'NL BE SR AW CW BQ SX', NORDIC: 'SE NO DK IS FO GL AX SJ', FINNISH: 'FI',
  BALTIC: 'EE LV LT', RUSSIAN: 'RU BY', UKRAINIAN: 'UA', POLISH: 'PL', CZECH: 'CZ SK', HUNGARIAN: 'HU', BALKAN: 'RS HR BA ME SI MK', BULGARIAN: 'BG', ALBANIAN: 'AL', ROMANIAN: 'RO MD', GREEK: 'GR CY',
  WEST_AFRICA: 'SN ML GN GM CI BF NE TG BJ SL LR', NIGERIAN: 'NG', GHANAIAN: 'GH', EAST_AFRICA: 'KE TZ UG RW BI SS KM', HORN: 'ET ER SO DJ', CENTRAL_AFRICA: 'CM CD CG GA CF TD',
  SOUTHERN_AFRICA: 'ZA ZW ZM BW NA LS SZ MW', MALAGASY: 'MG MU SC', CARIBBEAN: 'JM TT BB GY BS BZ AG DM GD KN LC VC AI BM KY MS TC VG VI', HAITIAN: 'HT', PACIFIC: 'FJ WS TO VU SB PG TV KI NR FM MH PW CK NU TK AS GU MP PF',
};
// Countries where more than one set of names is common; repeated ones come up more often
const MIXED = { MY: ['MALAY', 'MALAY', 'MALAY', 'MALAYSIA_CN', 'MALAYSIA_IN'], SG: ['CHINESE', 'CHINESE', 'MALAY', 'INDIAN'], BE: ['DUTCH', 'FRENCH'], CH: ['GERMAN', 'GERMAN', 'FRENCH', 'ITALIAN'],
  CA: ['ENGLISH', 'ENGLISH', 'FRENCH'], US: ['ENGLISH', 'ENGLISH', 'LATIN'], NZ: ['ENGLISH', 'ENGLISH', 'PACIFIC'], GB: ['ENGLISH', 'ENGLISH', 'ENGLISH', 'SCOTTISH'], ZA: ['SOUTHERN_AFRICA', 'SOUTHERN_AFRICA', 'SOUTHERN_AFRICA', 'ENGLISH'] };
const POOL_OF = Object.fromEntries(Object.entries(BY_COUNTRY).flatMap(([pool, codes]) => codes.split(' ').map((code) => [code, [pool]])));
// A name of two words is written with _ between them
const split = (text) => text.split(' ').map((name) => name.replaceAll('_', ' '));
const LISTS = Object.fromEntries(Object.entries(POOLS).map(([id, [first, last]]) => [id, [split(first), split(last)]]));

// A name for a player from this country that is not in `used` yet. rng(n) returns an integer from 0 to n-1.
function nameFrom(country, rng, used = new Set()) {
  const pools = MIXED[country] ?? POOL_OF[country] ?? ['ENGLISH'];
  for (let i = 0; ; i++) {
    const [first, last] = LISTS[pools[rng(pools.length)]];
    const name = `${first[rng(first.length)]} ${last[rng(last.length)]}`;
    if (!used.has(name) || i > 200) { used.add(name); return name; }
  }
}

module.exports = { nameFrom, LISTS };

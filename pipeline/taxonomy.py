"""
pipeline/taxonomy.py — three-level topic taxonomy for the sense classification.

Structure: Domain (level 1) -> Subcategory (level 2) -> Category (level 3, leaf).
~21 domains, ~130 subcategories, ~1000 leaves.  Every node carries:
  slug    — globally-unique, lowercase-hyphen (leaf slugs are namespaced by
            their subcategory slug so collisions are impossible)
  nameEn  — English display name
  namePl  — Polish display name

LEAF_KEYWORDS maps leaf slug -> list of English/Polish keyword patterns used by
the classifier (see process.step_categories).  Matching semantics: each pattern
is matched case-insensitively with a word-start boundary (regex ``\\b<pattern>``)
against the haystack "lemma + definition + Polish translations".  Leaves without
an explicit entry fall back to auto-derived patterns from their English name
(see `keywords_for_leaf`); that fallback is part of the documented heuristics
(README.md).
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

# (domain_slug, nameEn, namePl, [(sub_slug, sub_en, sub_pl, [(leaf_en, leaf_pl), ...]), ...])
TAXONOMY: List[Tuple[str, str, str, List[Tuple[str, str, str, List[Tuple[str, str]]]]]] = [
    # ------------------------------------------------------------------ 1
    ("everyday-life", "Everyday Life", "Życie codzienne", [
        ("everyday-life-daily-routines", "Daily Routines", "Codzienne czynności", [
            ("waking up", "budzenie się"), ("sleeping", "sen i spanie"),
            ("hygiene", "higiena"), ("getting dressed", "ubieranie się"),
            ("housework", "prace domowe"), ("errands", "zlecenia i sprawunki"),
            ("free time", "czas wolny"), ("rest", "odpoczynek"),
        ]),
        ("everyday-life-personal-objects", "Personal Objects", "Przedmioty osobiste", [
            ("wallets and purses", "portfele"), ("keys", "klucze"),
            ("glasses", "okulary"), ("watches", "zegarki"),
            ("phones", "telefony"), ("bags and backpacks", "torby i plecaki"),
            ("umbrellas", "parasole"), ("cosmetics", "kosmetyki"),
        ]),
        ("everyday-life-shopping", "Shopping", "Zakupy", [
            ("shops", "sklepy"), ("paying", "płacenie"),
            ("prices", "ceny"), ("groceries", "artykuły spożywcze"),
            ("clothing stores", "sklepy odzieżowe"), ("markets", "targi"),
            ("discounts", "rabaty"), ("baskets and carts", "koszyki i wózki"),
        ]),
        ("everyday-life-food-meals", "Meals", "Posiłki", [
            ("breakfast", "śniadanie"), ("lunch", "lunch"),
            ("dinner", "kolacja"), ("snacks", "przekąski"),
            ("dining out", "jedzenie na mieście"), ("cooking", "gotowanie"),
            ("baking", "pieczenie"), ("leftovers", "resztki"),
        ]),
        ("everyday-life-weather-seasons", "Weather & Seasons", "Pogoda i pory roku", [
            ("sun and heat", "słońce i upał"), ("rain", "deszcz"),
            ("snow and ice", "śnieg i lód"), ("wind and storms", "wiatr i burze"),
            ("clouds and fog", "chmury i mgła"), ("spring", "wiosna"),
            ("summer", "lato"), ("autumn", "jesień"), ("winter", "zima"),
        ]),
        ("everyday-life-clothing-fashion", "Clothing & Fashion", "Ubrania i moda", [
            ("tops", "góry"), ("bottoms", "spodnie i spódnice"),
            ("outerwear", "okrycia wierzchnie"), ("footwear", "obuwie"),
            ("accessories", "akcesoria"), ("fabrics", "tkaniny"),
            ("sizes and fit", "rozmiary i krój"), ("jewelry", "biżuteria"),
        ]),
        ("everyday-life-celebrations", "Celebrations & Holidays", "Święta i uroczystości", [
            ("birthdays", "urodziny"), ("weddings", "wesela"),
            ("christmas", "Boże Narodzenie"), ("easter", "Wielkanoc"),
            ("national holidays", "święta narodowe"), ("parties", "imprezy"),
            ("gifts", "prezenty"),
        ]),
    ]),
    # ------------------------------------------------------------------ 2
    ("people-society", "People & Society", "Ludzie i społeczeństwo", [
        ("people-society-family", "Family & Kinship", "Rodzina", [
            ("parents", "rodzice"), ("siblings", "rodzeństwo"),
            ("grandparents", "dziadkowie"), ("marriage", "małżeństwo"),
            ("children", "dzieci"), ("relatives", "krewni"),
            ("in-laws", "powinowaci"),
        ]),
        ("people-society-relationships", "Relationships", "Relacje", [
            ("friendship", "przyjaźń"), ("love", "miłość"),
            ("conflict", "konflikt"), ("dating", "randki"), ("trust", "zaufanie"),
        ]),
        ("people-society-appearance", "Appearance", "Wygląd", [
            ("face", "twarz"), ("hair", "włosy"), ("body shape", "sylwetka"),
            ("skin", "skóra"), ("beauty", "uroda"),
        ]),
        ("people-society-personality", "Personality Traits", "Cechy charakteru", [
            ("kindness", "życzliwość"), ("honesty", "uczciwość"),
            ("courage", "odwaga"), ("stubbornness", "upór"),
            ("cheerfulness", "pogoda ducha"), ("shyness", "nieśmiałość"),
            ("generosity", "hojność"),
        ]),
        ("people-society-social-groups", "Social Groups", "Grupy społeczne", [
            ("community", "społeczność"), ("neighbours", "sąsiedzi"),
            ("strangers", "obcy ludzie"), ("crowds", "tłumy"), ("clubs", "kluby"),
        ]),
        ("people-society-life-stages", "Life Stages", "Etapy życia", [
            ("birth", "narodziny"), ("childhood", "dzieciństwo"),
            ("adolescence", "dojrzewanie"), ("adulthood", "dorosłość"),
            ("old age", "starość"), ("death", "śmierć"),
        ]),
        ("people-society-customs", "Customs & Traditions", "Zwyczaje i tradycje", [
            ("politeness", "grzeczność"), ("etiquette", "etykieta"),
            ("folklore", "folklor"),
        ]),
    ]),
    # ------------------------------------------------------------------ 3
    ("food-drink", "Food & Drink", "Jedzenie i picie", [
        ("food-drink-fruits", "Fruits", "Owoce", [
            ("apples and pears", "jabłka i gruszki"), ("citrus", "cytrusy"),
            ("berries", "jagody"), ("stone fruits", "owoce pestkowe"),
            ("tropical fruits", "owoce tropikalne"), ("melons", "melony"),
            ("dried fruits", "owoce suszone"),
        ]),
        ("food-drink-vegetables", "Vegetables", "Warzywa", [
            ("root vegetables", "warzywa korzeniowe"), ("leafy vegetables", "warzywa liściaste"),
            ("alliums", "cebulowe"), ("legumes", "rośliny strączkowe"),
            ("squash", "dyniowate"), ("mushrooms", "grzyby"), ("herbs", "zioła"),
        ]),
        ("food-drink-meat-fish", "Meat & Fish", "Mięso i ryby", [
            ("poultry", "drób"), ("beef", "wołowina"), ("pork", "wieprzowina"),
            ("lamb and game", "jagnięcina i dziczyzna"), ("fish", "ryby"),
            ("seafood", "owoce morza"), ("cured meats", "wędliny"),
        ]),
        ("food-drink-dairy-eggs", "Dairy & Eggs", "Nabiał i jaja", [
            ("milk", "mleko"), ("cheese", "sery"), ("yoghurt", "jogurt"),
            ("butter and cream", "masło i śmietana"), ("eggs", "jaja"),
        ]),
        ("food-drink-grains-baking", "Grains & Baking", "Zboża i wypieki", [
            ("bread", "pieczywo"), ("pastry", "ciasta francuskie i muffiny"),
            ("cakes", "ciasta"), ("pasta", "makarony"),
            ("rice and cereals", "ryż i płatki"), ("flour", "mąka"),
            ("cookies", "ciasteczka"),
        ]),
        ("food-drink-sweets-snacks", "Sweets & Snacks", "Słodycze i przekąski", [
            ("chocolate", "czekolada"), ("candy", "cukierki"),
            ("ice cream", "lody"), ("crisps and crackers", "chipsy i krakersy"),
            ("nuts", "orzechy"), ("jam and honey", "dżem i miód"),
        ]),
        ("food-drink-beverages", "Beverages", "Napoje", [
            ("water", "woda"), ("coffee", "kawa"), ("tea", "herbata"),
            ("juice", "sok"), ("soft drinks", "napoje gazowane"),
            ("beer", "piwo"), ("wine", "wino"), ("spirits", "alkohole mocne"),
        ]),
        ("food-drink-condiments", "Condiments & Spices", "Przyprawy i dodatki", [
            ("salt and pepper", "sól i pieprz"), ("spices", "przyprawy"),
            ("sauces", "sosy"), ("oils", "oleje"), ("vinegar", "ocet"),
            ("sugar", "cukier"),
        ]),
    ]),
    # ------------------------------------------------------------------ 4
    ("home-living", "Home & Living", "Dom i mieszkanie", [
        ("home-living-rooms", "Rooms & Spaces", "Pokoje i przestrzenie", [
            ("kitchen", "kuchnia"), ("bathroom", "łazienka"),
            ("bedroom", "sypialnia"), ("living room", "pokój dzienny"),
            ("garden and balcony", "ogród i balkon"),
            ("attic and basement", "strych i piwnica"), ("hallway", "korytarz"),
        ]),
        ("home-living-furniture", "Furniture", "Meble", [
            ("seating", "siedziska"), ("tables", "stoły"), ("beds", "łóżka"),
            ("storage furniture", "meble do przechowywania"), ("desks", "biurka"),
            ("outdoor furniture", "meble ogrodowe"),
        ]),
        ("home-living-appliances", "Appliances", "Sprzęty domowe", [
            ("laundry appliances", "sprzęt do prania"),
            ("kitchen appliances", "sprzęt kuchenny"),
            ("cleaning devices", "urządzenia do sprzątania"),
            ("heating and cooling", "ogrzewanie i chłodzenie"),
        ]),
        ("home-living-tableware", "Tableware", "Zastawa stołowa", [
            ("dishes", "naczynia"), ("glasses and cups", "szklanki i kubki"),
            ("cutlery", "sztućce"), ("pots and pans", "garnek i patelnie"),
            ("containers", "pojemniki"),
        ]),
        ("home-living-cleaning", "Cleaning & Order", "Sprzątanie i porządek", [
            ("cleaning tools", "narzędzia do sprzątania"), ("tidying", "porządkowanie"),
            ("waste", "odpady"),
        ]),
        ("home-living-structure", "House Structure", "Konstrukcja domu", [
            ("walls and floors", "ściany i podłogi"),
            ("doors and windows", "drzwi i okna"), ("roof", "dach"),
            ("stairs", "schody"), ("fireplace", "kominek"),
        ]),
        ("home-living-tools", "Tools & Hardware", "Narzędzia", [
            ("hand tools", "narzędzia ręczne"), ("power tools", "narzędzia elektryczne"),
            ("fasteners", "łączniki"), ("paints", "farby"),
        ]),
    ]),
    # ------------------------------------------------------------------ 5
    ("travel-transport", "Travel & Transport", "Podróże i transport", [
        ("travel-transport-road-vehicles", "Road Vehicles", "Pojazdy drogowe", [
            ("cars", "samochody"), ("bicycles", "rowery"),
            ("motorcycles", "motocykle"), ("trucks and vans", "ciężarówki i busy"),
            ("buses", "autobusy"),
        ]),
        ("travel-transport-rail-air-water", "Rail, Air & Water", "Kolej, loty i woda", [
            ("trains", "pociągi"), ("planes", "samoloty"),
            ("ships and boats", "statki i łodzie"), ("airports", "lotniska"),
            ("stations", "dworce"),
        ]),
        ("travel-transport-planning", "Travel Planning", "Planowanie podróży", [
            ("tickets", "bilety"), ("luggage", "bagaż"),
            ("accommodation", "noclegi"), ("bookings", "rezerwacje"),
            ("passports and visas", "paszporty i wizy"), ("maps", "mapy"),
        ]),
        ("travel-transport-directions", "Directions & Movement", "Kierunki i ruch", [
            ("turning", "skręcanie"), ("distance", "odległość"),
            ("speed", "prędkość"), ("arriving and leaving", "przyjazdy i wyjazdy"),
            ("getting lost", "gubienie drogi"),
        ]),
        ("travel-transport-infrastructure", "Road Infrastructure", "Infrastruktura drogowa", [
            ("roads", "drogi"), ("bridges and tunnels", "mosty i tunele"),
            ("traffic signs", "znaki drogowe"), ("fuel stations", "stacje paliw"),
            ("parking", "parkowanie"),
        ]),
        ("travel-transport-tourism", "Tourism", "Turystyka", [
            ("sightseeing", "zwiedzanie"), ("beaches", "plaże"),
            ("camping", "kemping"), ("resorts", "kurorty"), ("souvenirs", "pamiątki"),
        ]),
    ]),
    # ------------------------------------------------------------------ 6
    ("work-business", "Work & Business", "Praca i biznes", [
        ("work-business-white-collar", "White-Collar Professions", "Zawody biurowe", [
            ("management", "kierownictwo"), ("office staff", "pracownicy biurowi"),
            ("engineering professions", "inżynierowie"), ("law professions", "prawnicy"),
            ("medicine professions", "lekarze"), ("teaching professions", "nauczyciele"),
            ("science professions", "naukowcy"), ("media professions", "mediasy"),
        ]),
        ("work-business-trades", "Skilled Trades", "Zawody rzemieślnicze", [
            ("construction trades", "budowlanci"), ("mechanics", "mechanicy"),
            ("tailors", "krawcy"), ("chefs", "kucharze"),
            ("hairdressers", "fryzjerzy"), ("farmers", "rolnicy"),
        ]),
        ("work-business-workplace", "Workplace", "Miejsce pracy", [
            ("meetings", "spotkania"), ("deadlines", "terminy"),
            ("shifts", "zmiany"), ("breaks", "przerwy"),
            ("colleagues", "koledzy z pracy"), ("work equipment", "wyposażenie pracy"),
        ]),
        ("work-business-job-hunting", "Job Hunting", "Szukanie pracy", [
            ("applications", "aplikacje o pracę"), ("interviews", "rozmowy kwalifikacyjne"),
            ("contracts", "umowy"), ("promotion", "awans"), ("resignation", "wypowiedzenie"),
        ]),
        ("work-business-company", "Company Structure", "Struktura firmy", [
            ("departments", "działy"), ("startups", "startupy"),
            ("corporations", "korporacje"), ("small business", "mały biznes"),
        ]),
        ("work-business-marketing", "Marketing & Sales", "Marketing i sprzedaż", [
            ("advertising", "reklama"), ("customers", "klienci"),
            ("deals", "transakcje"), ("brands", "marki"),
        ]),
        ("work-business-communication", "Business Communication", "Komunikacja biznesowa", [
            ("presentations", "prezentacje"), ("negotiations", "negocjacje"),
            ("reports", "raporty"), ("correspondence", "korespondencja"),
        ]),
    ]),
    # ------------------------------------------------------------------ 7
    ("money-finance", "Money & Finance", "Pieniądze i finanse", [
        ("money-finance-payment", "Payments", "Płatności", [
            ("cash", "gotówka"), ("cards", "karty płatnicze"),
            ("transfers", "przelewy"), ("online payments", "płatności online"),
            ("cheques", "czeki"),
        ]),
        ("money-finance-banking", "Banking", "Bankowość", [
            ("accounts", "konta"), ("loans", "kredyty"), ("savings", "oszczędności"),
            ("interest rates", "oprocentowanie"), ("mortgages", "hipoteki"),
        ]),
        ("money-finance-income-taxes", "Income & Taxes", "Dochody i podatki", [
            ("salary", "pensja"), ("wages", "płaca"), ("taxes", "podatki"),
            ("benefits", "świadczenia"), ("pensions", "emerytury"),
        ]),
        ("money-finance-spending", "Spending & Saving", "Wydatki i oszczędzanie", [
            ("budgeting", "budżetowanie"), ("bills", "rachunki"), ("debts", "długi"),
            ("bargains", "okazje"), ("spending habits", "nawyki wydatkowe"),
        ]),
        ("money-finance-investing", "Investing", "Inwestowanie", [
            ("stocks", "akcje"), ("bonds", "obligacje"), ("funds", "fundusze"),
            ("real estate", "nieruchomości"), ("crypto", "kryptowaluty"),
        ]),
        ("money-finance-currency", "Currency & Exchange", "Waluty i wymiana", [
            ("coins and notes", "monety i banknoty"), ("exchange rates", "kursy walut"),
            ("foreign currency", "waluta obca"),
        ]),
    ]),
    # ------------------------------------------------------------------ 8
    ("education-learning", "Education & Learning", "Edukacja i nauka", [
        ("education-learning-school", "School Life", "Życie szkolne", [
            ("primary school", "szkoła podstawowa"), ("secondary school", "szkoła średnia"),
            ("school subjects", "przedmioty szkolne"), ("timetables", "plany lekcji"),
            ("breaks", "przerwy"), ("school buildings", "budynki szkolne"),
        ]),
        ("education-learning-university", "University", "Studia", [
            ("lectures", "wykłady"), ("degrees", "stopnie naukowe"),
            ("campus", "kampus"), ("academic research", "badania naukowe"),
            ("dormitories", "akademiki"),
        ]),
        ("education-learning-studying", "Studying", "Uczenie się", [
            ("homework", "prace domowe"), ("exams", "egzaminy"),
            ("notes", "notatki"), ("memorising", "zapamiętywanie"),
            ("revision", "powtórki"),
        ]),
        ("education-learning-teaching", "Teaching", "Nauczanie", [
            ("teachers", "nauczyciele"), ("lessons", "lekcje"),
            ("grading", "ocenianie"), ("discipline", "dyscyplina"),
        ]),
        ("education-learning-materials", "Materials & Equipment", "Materiały i przybory", [
            ("books", "książki"), ("stationery", "przybory szkolne"),
            ("boards", "tablice"), ("backpacks", "plecaki"),
        ]),
        ("education-learning-languages", "Language Learning", "Nauka języków", [
            ("vocabulary", "słownictwo"), ("grammar", "gramatyka"),
            ("pronunciation", "wymowa"), ("fluency", "płynność"),
        ]),
    ]),
    # ------------------------------------------------------------------ 9
    ("health-body", "Health & Body", "Zdrowie i ciało", [
        ("health-body-body-parts", "Body Parts", "Części ciała", [
            ("head and face", "głowa i twarz"), ("torso", "tułów"),
            ("limbs", "kończyny"), ("internal organs", "narządy wewnętrzne"),
            ("bones and joints", "kości i stawy"), ("skin hair nails", "skóra, włosy, paznokcie"),
        ]),
        ("health-body-illness", "Illness", "Choroby", [
            ("common illnesses", "powszechne choroby"), ("chronic diseases", "choroby przewlekłe"),
            ("infections", "infekcje"), ("allergies", "alergie"), ("injuries", "urazy"),
        ]),
        ("health-body-symptoms", "Symptoms", "Objawy", [
            ("pain", "ból"), ("fever", "gorączka"), ("coughing", "kaszel"),
            ("fatigue", "zmęczenie"), ("dizziness", "zawroty głowy"),
        ]),
        ("health-body-treatment", "Treatment & Medicine", "Leczenie i leki", [
            ("medication", "leki"), ("surgery", "chirurgia"), ("therapy", "terapia"),
            ("first aid", "pierwsza pomoc"), ("home remedies", "domowe sposoby"),
        ]),
        ("health-body-healthcare", "Healthcare System", "Ochrona zdrowia", [
            ("doctors", "lekarze"), ("hospitals", "szpitale"), ("pharmacies", "apteki"),
            ("insurance", "ubezpieczenie"), ("appointments", "wizyty"),
        ]),
        ("health-body-lifestyle", "Healthy Lifestyle", "Zdrowy styl życia", [
            ("exercise habits", "ćwiczenia"), ("diets", "dieta"),
            ("sleep hygiene", "higiena snu"), ("wellbeing", "dobrostan"),
        ]),
    ]),
    # ------------------------------------------------------------------ 10
    ("nature-environment", "Nature & Environment", "Natura i środowisko", [
        ("nature-environment-plants", "Plants & Trees", "Rośliny i drzewa", [
            ("flowers", "kwiaty"), ("trees", "drzewa"), ("bushes", "krzewy"),
            ("grasses", "trawy"), ("mosses and ferns", "mchy i paprocie"),
            ("crops", "uprawy"),
        ]),
        ("nature-environment-landscapes", "Landscapes", "Krajobraz", [
            ("mountains", "góry"), ("valleys", "doliny"), ("forests", "lasy"),
            ("deserts", "pustynie"), ("rivers and lakes", "rzeki i jeziora"),
            ("sea and coast", "morze i wybrzeże"), ("islands", "wyspy"),
        ]),
        ("nature-environment-weather-phenomena", "Weather Phenomena", "Zjawiska pogodowe", [
            ("rain and storms", "deszcze i burze"), ("drought", "susza"),
            ("floods", "powodzie"), ("frost", "mróz"), ("fog", "mgła"),
        ]),
        ("nature-environment-ecology", "Ecology", "Ekologia", [
            ("pollution", "zanieczyszczenie"), ("recycling", "recykling"),
            ("conservation", "ochrona przyrody"), ("climate change", "zmiany klimatu"),
            ("renewables", "odnawialne źródła energii"),
        ]),
        ("nature-environment-materials", "Natural Materials", "Materiały naturalne", [
            ("wood", "drewno"), ("stone", "kamień"), ("clay", "glina"),
            ("sand", "piasek"), ("coal", "węgiel"), ("minerals", "minerały"),
        ]),
        ("nature-environment-universe", "The Universe", "Wszechświat", [
            ("stars", "gwiazdy"), ("planets", "planety"), ("moon and sun", "księżyc i słońce"),
            ("galaxies", "galaktyki"), ("space exploration", "eksploracja kosmosu"),
        ]),
    ]),
    # ------------------------------------------------------------------ 11
    ("animals", "Animals", "Zwierzęta", [
        ("animals-pets", "Pets", "Zwierzęta domowe", [
            ("dogs", "psy"), ("cats", "koty"), ("small pets", "małe zwierzęta"),
            ("pet care", "opieka nad zwierzętami"),
        ]),
        ("animals-farm", "Farm Animals", "Zwierzęta gospodarskie", [
            ("cattle", "bydło"), ("pigs", "świnie"), ("sheep and goats", "owce i kozy"),
            ("poultry farming", "drób hodowlany"), ("horses", "konie"),
        ]),
        ("animals-wild-mammals", "Wild Mammals", "Dzikie ssaki", [
            ("big cats", "kotowate"), ("wolves and bears", "wilki i niedźwiedzie"),
            ("rodents", "gryzonie"), ("deer and antelopes", "jelenie i antylopy"),
            ("primates", "naczelne"), ("marine mammals", "ssaki morskie"),
        ]),
        ("animals-birds", "Birds", "Ptaki", [
            ("songbirds", "ptaki śpiewające"), ("birds of prey", "ptaki drapieżne"),
            ("waterbirds", "ptaki wodne"), ("farm birds", "ptaki hodowlane"),
        ]),
        ("animals-aquatic", "Fish & Aquatic Life", "Ryby i życie wodne", [
            ("freshwater fish", "ryby słodkowodne"), ("sea fish", "ryby morskie"),
            ("shellfish", "skorupiaki"), ("aquatic insects", "owady wodne"),
        ]),
        ("animals-insects", "Insects & Spiders", "Owady i pająki", [
            ("bees and wasps", "pszczoły i osy"), ("butterflies", "motyle"),
            ("beetles", "chrząszcze"), ("flies and mosquitoes", "muchy i komary"),
            ("spiders", "pająki"),
        ]),
        ("animals-reptiles", "Reptiles & Amphibians", "Gady i płazy", [
            ("snakes", "węże"), ("lizards", "jaszczurki"), ("turtles", "żółwie"),
            ("frogs", "żaby"),
        ]),
        ("animals-body-behaviour", "Animal Body & Behaviour", "Ciało i zachowanie zwierząt", [
            ("fur and feathers", "futro i pióra"), ("habitats", "siedliska"),
            ("feeding", "żerowanie"), ("animal movement", "poruszanie się zwierząt"),
            ("animal sounds", "odgłosy zwierząt"),
        ]),
    ]),
    # ------------------------------------------------------------------ 12
    ("science-technology", "Science & Technology", "Nauka i technologia", [
        ("science-technology-biology", "Biology", "Biologia", [
            ("cells and genetics", "komórki i genetyka"), ("evolution", "ewolucja"),
            ("anatomy research", "badania anatomiczne"), ("botany", "botanika"),
            ("zoology", "zoologia"),
        ]),
        ("science-technology-chemistry", "Chemistry", "Chemia", [
            ("elements", "pierwiastki"), ("compounds", "związki chemiczne"),
            ("reactions", "reakcje"), ("laboratory", "laboratorium"),
        ]),
        ("science-technology-physics", "Physics", "Fizyka", [
            ("mechanics", "mechanika"), ("electricity and magnetism", "elektryczność i magnetyzm"),
            ("optics", "optyka"), ("thermodynamics", "termodynamika"),
            ("relativity and quantum", "względność i kwanty"),
        ]),
        ("science-technology-mathematics", "Mathematics", "Matematyka", [
            ("arithmetic", "arytmetyka"), ("geometry", "geometria"),
            ("algebra", "algebra"), ("statistics", "statystyka"), ("calculus", "analiza matematyczna"),
        ]),
        ("science-technology-astronomy", "Astronomy", "Astronomia", [
            ("observation", "obserwacja"), ("cosmology", "kosmologia"),
        ]),
        ("science-technology-engineering", "Engineering", "Inżynieria", [
            ("construction engineering", "inżynieria budowlana"),
            ("mechanical engineering", "inżynieria mechaniczna"),
            ("electrical engineering", "inżynieria elektryczna"),
            ("materials science", "badania materiałów"),
        ]),
        ("science-technology-research", "Research Methods", "Metoda naukowa", [
            ("experiments", "eksperymenty"), ("hypotheses", "hipotezy"),
            ("publications", "publikacje"), ("measurements", "pomiary"),
        ]),
    ]),
    # ------------------------------------------------------------------ 13
    ("computing-internet", "Computing & Internet", "Informatyka i internet", [
        ("computing-internet-hardware", "Hardware", "Sprzęt komputerowy", [
            ("computers", "komputery"), ("peripherals", "peryferia"),
            ("components", "podzespoły"), ("mobile devices", "urządzenia mobilne"),
            ("storage", "pamięć masowa"),
        ]),
        ("computing-internet-software", "Software", "Oprogramowanie", [
            ("operating systems", "systemy operacyjne"), ("applications", "aplikacje"),
            ("office software", "oprogramowanie biurowe"),
            ("updates and licenses", "aktualizacje i licencje"),
        ]),
        ("computing-internet-web", "Internet & Web", "Internet i sieć", [
            ("websites", "strony internetowe"), ("browsers", "przeglądarki"),
            ("email", "poczta elektroniczna"), ("search", "wyszukiwanie"),
            ("downloads", "pobieranie"),
        ]),
        ("computing-internet-programming", "Programming", "Programowanie", [
            ("code", "kod"), ("bugs and debugging", "błędy i debugowanie"),
            ("algorithms", "algorytmy"), ("databases", "bazy danych"),
        ]),
        ("computing-internet-security", "Digital Security", "Bezpieczeństwo cyfrowe", [
            ("passwords", "hasła"), ("malware", "złośliwe oprogramowanie"),
            ("privacy", "prywatność"), ("backups", "kopie zapasowe"),
        ]),
        ("computing-internet-online-communication", "Online Communication", "Komunikacja online", [
            ("chats", "czaty"), ("social media", "media społecznościowe"),
            ("video calls", "rozmowy wideo"), ("forums", "fora"),
        ]),
    ]),
    # ------------------------------------------------------------------ 14
    ("arts-culture", "Arts & Culture", "Sztuka i kultura", [
        ("arts-culture-music", "Music", "Muzyka", [
            ("music genres", "gatunki muzyczne"), ("instruments", "instrumenty"),
            ("vocals", "śpiew"), ("notation", "nuty"), ("concerts", "koncerty"),
        ]),
        ("arts-culture-visual-arts", "Visual Arts", "Sztuki wizualne", [
            ("painting", "malarstwo"), ("drawing", "rysunek"),
            ("sculpture", "rzeźba"), ("photography", "fotografia"),
            ("exhibitions", "wystawy"),
        ]),
        ("arts-culture-literature", "Literature", "Literatura", [
            ("novels", "powieści"), ("poetry", "poezja"), ("drama", "dramat"),
            ("fairy tales", "baśnie"), ("reading", "czytanie"),
        ]),
        ("arts-culture-film-theatre", "Film & Theatre", "Film i teatr", [
            ("cinema", "kino"), ("acting", "aktorstwo"), ("theatre", "teatr"),
            ("animation", "animacja"),
        ]),
        ("arts-culture-architecture", "Architecture", "Architektura", [
            ("architectural styles", "style architektoniczne"),
            ("monuments", "zabytki"), ("interior design", "design wnętrz"),
        ]),
        ("arts-culture-media", "Media", "Media", [
            ("television", "telewizja"), ("radio", "radio"),
            ("press", "prasa"), ("journalism", "dziennikarstwo"),
        ]),
        ("arts-culture-events", "Cultural Events", "Wydarzenia kulturowe", [
            ("festivals", "festiwale"), ("museums", "muzea"),
            ("folklore events", "wydarzenia folklorystyczne"), ("awards", "nagrody"),
        ]),
    ]),
    # ------------------------------------------------------------------ 15
    ("sports-games", "Sports & Games", "Sport i gry", [
        ("sports-games-ball-sports", "Ball Sports", "Sporty z piłką", [
            ("football", "piłka nożna"), ("basketball", "koszykówka"),
            ("volleyball", "siatkówka"), ("tennis", "tenis"),
            ("baseball and cricket", "baseball i krykiet"), ("golf", "golf"),
        ]),
        ("sports-games-athletics", "Athletics", "Lekkoatletyka", [
            ("running", "bieganie"), ("jumping", "skoki"), ("throwing", "rzuty"),
            ("marathons", "maratony"),
        ]),
        ("sports-games-water-winter", "Water & Winter Sports", "Sporty wodne i zimowe", [
            ("swimming", "pływanie"), ("sailing", "żeglarstwo"),
            ("skiing", "narciarstwo"), ("snowboarding", "snowboard"),
            ("skating", "łyżwiarstwo"),
        ]),
        ("sports-games-combat-cycling", "Combat Sports & Cycling", "Sporty walki i kolarstwo", [
            ("boxing", "boks"), ("martial arts", "sztuki walki"),
            ("fencing", "szermierka"), ("cycling", "kolarstwo"),
        ]),
        ("sports-games-fitness", "Fitness & Training", "Fitness i trening", [
            ("gym", "siłownia"), ("yoga", "joga"), ("stretching", "rozciąganie"),
            ("workout", "trening"),
        ]),
        ("sports-games-board-card", "Board & Card Games", "Gry planszowe i karciane", [
            ("chess", "szachy"), ("card games", "gry karciane"),
            ("board games", "gry planszowe"), ("dice", "kości do gry"),
        ]),
        ("sports-games-video-games", "Video Games", "Gry wideo", [
            ("gaming genres", "gatunki gier"), ("consoles", "konsole"),
            ("esports", "e-sport"),
        ]),
        ("sports-games-competitions", "Competitions", "Zawody", [
            ("olympics", "igrzyska olimpijskie"), ("tournaments", "turnieje"),
            ("teams and coaching", "drużyny i trenerzy"), ("scores", "wyniki"),
        ]),
    ]),
    # ------------------------------------------------------------------ 16
    ("emotions-personality", "Emotions & Personality", "Emocje i osobowość", [
        ("emotions-personality-positive", "Positive Emotions", "Emocje pozytywne", [
            ("joy", "radość"), ("love feelings", "uczucie miłości"),
            ("hope", "nadzieja"), ("pride", "duma"), ("relief", "ulga"),
        ]),
        ("emotions-personality-negative", "Negative Emotions", "Emocje negatywne", [
            ("anger", "gniew"), ("fear", "strach"), ("sadness", "smutek"),
            ("disgust", "obrzydzenie"), ("envy", "zawiść"), ("shame", "wstyd"),
        ]),
        ("emotions-personality-complex", "Complex Emotions", "Emocje złożone", [
            ("jealousy", "zazdrość"), ("nostalgia", "nostalgia"),
            ("embarrassment", "zażenowanie"), ("guilt", "poczucie winy"),
            ("loneliness", "samotność"),
        ]),
        ("emotions-personality-states", "Mental States", "Stany psychiczne", [
            ("stress", "stres"), ("calm", "spokój"), ("boredom", "nuda"),
            ("excitement", "ekscytacja"), ("concentration", "koncentracja"),
        ]),
        ("emotions-personality-attitudes", "Attitudes", "Postawy", [
            ("optimism", "optymizm"), ("pessimism", "pesymizm"),
            ("patience", "cierpliwość"), ("ambition", "ambicja"), ("humility", "pokora"),
        ]),
        ("emotions-personality-coping", "Coping & Expression", "Radzenie sobie i wyrażanie", [
            ("comfort", "pocieszenie"), ("encouragement", "zachęta"),
            ("complaining", "narzekanie"), ("forgiveness", "wybaczenie"),
        ]),
    ]),
    # ------------------------------------------------------------------ 17
    ("communication-language", "Communication & Language", "Komunikacja i język", [
        ("communication-language-speech-acts", "Speech Acts", "Akty mowy", [
            ("greetings", "powitania"), ("apologies", "przeprosiny"),
            ("requests", "prośby"), ("invitations", "zaproszenia"),
            ("thanks", "podziękowania"), ("farewells", "pożegnania"),
            ("compliments", "komplementy"),
        ]),
        ("communication-language-conversation", "Conversation", "Rozmowa", [
            ("small talk", "rozmowy towarzyskie"), ("discussions", "dyskusje"),
            ("agreement and disagreement", "zgoda i niezgoda"),
            ("interruptions", "przerywanie"), ("silence", "cisza"),
        ]),
        ("communication-language-structure", "Language Structure", "Struktura języka", [
            ("words and meaning", "słowa i znaczenie"), ("sentences", "zdania"),
            ("sounds and letters", "dźwięki i litery"), ("punctuation", "interpunkcja"),
        ]),
        ("communication-language-writing", "Writing & Texts", "Pisanie i teksty", [
            ("letters", "listy"), ("essays", "eseje"),
            ("stories writing", "opowiadanie historii"),
            ("notes and messages", "notatki i wiadomości"), ("emails", "e-maile"),
        ]),
        ("communication-language-media-comm", "Communication Media", "Środki komunikacji", [
            ("telephone", "telefon"), ("postal", "pocztowy"),
            ("broadcasting", "nadawanie"), ("translation", "tłumaczenie"),
        ]),
        ("communication-language-rhetoric", "Rhetoric & Style", "Retoryka i styl", [
            ("persuasion", "perswazja"), ("jokes", "żarty"), ("sarcasm", "sarkazm"),
            ("politeness forms", "formy grzecznościowe"),
        ]),
    ]),
    # ------------------------------------------------------------------ 18
    ("time-numbers", "Time & Numbers", "Czas i liczby", [
        ("time-numbers-clock", "Clock Time", "Czas zegarowy", [
            ("hours and minutes", "godziny i minuty"), ("early and late", "wcześnie i późno"),
            ("schedules", "harmonogramy"), ("punctuality", "punktualność"),
        ]),
        ("time-numbers-days-months", "Days & Months", "Dni i miesiące", [
            ("weekdays", "dni robocze"), ("weekends", "weekendy"),
            ("months", "miesiące"), ("dates", "daty"),
        ]),
        ("time-numbers-calendar", "Calendar & Periods", "Kalendarium i okresy", [
            ("anniversaries", "rocznice"), ("deadlines", "terminy graniczne"),
            ("periods", "okresy"), ("holidays time", "urlopy i święta"),
        ]),
        ("time-numbers-quantity", "Quantity & Numbers", "Liczby i ilości", [
            ("counting", "liczenie"), ("large numbers", "duże liczby"),
            ("fractions", "ułamki"), ("percentages", "procenty"),
            ("approximations", "przybliżenia"),
        ]),
        ("time-numbers-measurement", "Measurement", "Miary", [
            ("length", "długość"), ("weight", "waga"), ("volume", "objętość"),
            ("temperature", "temperatura"), ("area", "powierzchnia"),
            ("speed measures", "miary prędkości"),
        ]),
        ("time-numbers-age-duration", "Age & Duration", "Wiek i trwanie", [
            ("age", "wiek"), ("duration", "czas trwania"),
            ("frequency", "częstotliwość"), ("past and future", "przeszłość i przyszłość"),
        ]),
    ]),
    # ------------------------------------------------------------------ 19
    ("law-politics", "Law & Politics", "Prawo i polityka", [
        ("law-politics-legal-system", "Legal System", "System prawny", [
            ("courts", "sądy"), ("judges and juries", "sędziowie i ławnicy"),
            ("lawyers", "prawnicy"), ("trials", "procesy"), ("evidence", "dowody"),
        ]),
        ("law-politics-crime", "Crime & Punishment", "Przestępstwa i kary", [
            ("crimes", "przestępstwa"), ("theft and robbery", "kradzież i rozbój"),
            ("violent crime", "przestępczość z użyciem przemocy"),
            ("fraud", "oszustwa"), ("penalties", "kary"), ("prison", "więzienie"),
        ]),
        ("law-politics-government", "Government", "Władze", [
            ("parliaments", "parlamenty"), ("presidents and prime ministers", "prezydenci i premierzy"),
            ("ministries", "ministerstwa"), ("elections", "wybory"), ("constitutions", "konstytucje"),
        ]),
        ("law-politics-policy", "Public Policy", "Polityka publiczna", [
            ("regulations", "przepisy"), ("welfare", "pomoc społeczna"),
            ("foreign policy", "polityka zagraniczna"),
        ]),
        ("law-politics-citizenship", "Citizenship", "Obywatelstwo", [
            ("rights", "prawa"), ("duties", "obowiązki"),
            ("identity documents", "dokumenty tożsamości"), ("migration", "migracja"),
        ]),
        ("law-politics-international", "International Relations", "Stosunki międzynarodowe", [
            ("treaties", "traktaty"), ("diplomacy", "dyplomacja"),
            ("war and peace", "wojna i pokój"), ("organizations", "organizacje"),
        ]),
    ]),
    # ------------------------------------------------------------------ 20
    ("industry-crafts", "Industry & Crafts", "Przemysł i rzemiosło", [
        ("industry-crafts-manufacturing", "Manufacturing", "Produkcja", [
            ("factories", "fabryki"), ("assembly", "montaż"),
            ("quality control", "kontrola jakości"), ("machinery", "maszyny"),
        ]),
        ("industry-crafts-materials", "Industrial Materials", "Materiały przemysłowe", [
            ("metals", "metale"), ("plastics", "tworzywa sztuczne"),
            ("textiles", "włókna i tkaniny"), ("glass and ceramics", "szkło i ceramika"),
            ("industrial chemicals", "chemikalia przemysłowe"),
        ]),
        ("industry-crafts-construction", "Construction", "Budownictwo", [
            ("building sites", "place budowy"), ("masonry", "murarstwo"),
            ("plumbing", "hydraulika"), ("electrics", "elektryka budowlana"),
            ("carpentry", "stolarstwo"),
        ]),
        ("industry-crafts-agriculture", "Agriculture", "Rolnictwo", [
            ("crop farming", "uprawa roli"), ("livestock farming", "chów zwierząt"),
            ("fisheries", "rybołówstwo"), ("forestry", "leśnictwo"),
        ]),
        ("industry-crafts-energy", "Energy", "Energia", [
            ("electricity production", "produkcja energii elektrycznej"),
            ("oil and gas", "ropa i gaz"), ("renewable energy", "energia odnawialna"),
            ("nuclear energy", "energia jądrowa"),
        ]),
        ("industry-crafts-logistics", "Logistics & Cargo", "Logistyka i transport towarów", [
            ("logistics", "logistyka"), ("shipping cargo", "przewozy towarowe"),
            ("warehousing", "magazynowanie"), ("delivery", "dostawy"),
        ]),
        ("industry-crafts-crafts-services", "Crafts & Services", "Rzemiosło i usługi", [
            ("tailoring crafts", "krawiectwo"), ("pottery", "garncarstwo"),
            ("jewelry making", "jubilerstwo"), ("repairs", "naprawy"),
        ]),
    ]),
    # ------------------------------------------------------------------ 21
    ("general", "General", "Ogólne", [
        ("general-core", "Core Vocabulary", "Słownictwo podstawowe", [
            ("general", "ogólne"), ("abstract ideas", "idee abstrakcyjne"),
            ("actions general", "czynności ogólne"), ("descriptions general", "opisy ogólne"),
            ("function words", "słowa funkcyjne"),
        ]),
    ]),
]

# ---------------------------------------------------------------------------
# EXTRA_LEAVES — second authoring batch merged into existing subcategories
# (leaf slug = subcat slug + "-" + slugified name, as everywhere else).
# ---------------------------------------------------------------------------

EXTRA_LEAVES: Dict[str, List[Tuple[str, str]]] = {
    "everyday-life-daily-routines": [("commuting", "dojazdy"), ("planning the day", "planowanie dnia"), ("waiting", "czekanie")],
    "everyday-life-personal-objects": [("contact lenses", "soczewki kontaktowe"), ("walking sticks", "laski"), ("watches straps", "paski do zegarków")],
    "everyday-life-shopping": [("opening hours", "godziny otwarcia"), ("complaints", "reklamacje"), ("shopping lists", "listy zakupowe"), ("haggling", "targowanie się")],
    "everyday-life-food-meals": [("barbecue", "grillowanie"), ("picnics", "pikniki"), ("food storage", "przechowywanie żywności"), ("school meals", "posiłki szkolne")],
    "everyday-life-weather-seasons": [("hail", "grad"), ("rainbow", "tęcza"), ("dew", "rosa"), ("climate zones", "strefy klimatyczne")],
    "everyday-life-clothing-fashion": [("fashion trends", "trendy w modzie"), ("buttons and zips", "guziki i zamki")],
    "everyday-life-celebrations": [("new year", "Nowy Rok"), ("halloween", "Halloween"), ("family reunions", "spotkania rodzinne"), ("carnival", "karnawał")],
    "people-society-family": [("adoption", "adopcja"), ("family trees", "drzewa genealogiczne"), ("twins", "bliźnięta")],
    "people-society-relationships": [("helping others", "pomoc innym"), ("betrayal", "zdrada"), ("gratitude", "wdzięczność")],
    "people-society-appearance": [("tattoos", "tatuaże"), ("makeup", "makijaż"), ("smiles", "uśmiechy")],
    "people-society-personality": [("laziness", "lenistwo"), ("creativity", "kreatywność"), ("wit", "dowcip")],
    "people-society-social-groups": [("volunteering", "wolontariat"), ("teamwork", "praca zespołowa")],
    "people-society-life-stages": [("funerals", "pogrzeby"), ("retirement", "przejście na emeryturę")],
    "people-society-customs": [("table manners", "savoir-vivre przy stole"), ("name days", "imieniny")],
    "food-drink-fruits": [("grapes", "winogrona"), ("figs and dates", "figi i daktyle"), ("olives", "oliwki")],
    "food-drink-vegetables": [("peppers", "papryka"), ("asparagus and artichokes", "szparagi i karczochy"), ("sprouts", "kiełki")],
    "food-drink-meat-fish": [("offal", "podroby"), ("meat cuts", "kroje mięsa")],
    "food-drink-dairy-eggs": [("egg dishes", "dania jajeczne")],
    "food-drink-grains-baking": [("sandwiches", "kanapki"), ("dumplings", "pierogi i kluski"), ("pancakes", "naleśniki")],
    "food-drink-sweets-snacks": [("desserts", "desery i puddingi")],
    "food-drink-beverages": [("smoothies", "koktajle"), ("hot chocolate", "gorąca czekolada"), ("cider", "cydr")],
    "food-drink-condiments": [("pickles", "ogórki kiszone"), ("leavening", "drożdże i proszek do pieczenia"), ("dressings", "dressingi")],
    "home-living-rooms": [("garage", "garaż"), ("laundry room", "pralnia domowa"), ("study room", "gabinet")],
    "home-living-furniture": [("mirrors", "lustra"), ("curtains and carpets", "zasłony i dywany"), ("coat racks", "wieszaki")],
    "home-living-appliances": [("small appliances", "drobne AGD"), ("sewing machines", "maszyny do szycia")],
    "home-living-tableware": [("trays", "tace"), ("bottles", "butelki"), ("napkins", "serwetki")],
    "home-living-cleaning": [("detergents", "detergenty"), ("laundry washing", "pranie")],
    "home-living-structure": [("fences and gates", "płoty i bramy"), ("insulation", "ocieplenie"), ("water wells", "studnie")],
    "home-living-tools": [("glues and tapes", "kleje i taśmy"), ("measuring tools", "narzędzia pomiarowe"), ("drills", "wiertarki")],
    "travel-transport-road-vehicles": [("taxis", "taksówki"), ("emergency vehicles", "pojazdy ratunkowe"), ("caravans", "przyczepy kempingowe")],
    "travel-transport-rail-air-water": [("harbours", "porty")],
    "travel-transport-planning": [("travel insurance", "ubezpieczenie podróżne"), ("travel guides", "przewodniki")],
    "travel-transport-directions": [("traffic jams", "korki"), ("milestones", "kamienie milowe")],
    "travel-transport-infrastructure": [("pedestrian crossings", "przejścia dla pieszych"), ("roundabouts", "ronda"), ("toll roads", "drogi płatne")],
    "travel-transport-tourism": [("guided tours", "wycieczki z przewodnikiem"), ("theme parks", "parki rozrywki"), ("hiking", "piesze wędrówki")],
    "work-business-white-collar": [("translators", "tłumacze"), ("psychologists", "psycholodzy")],
    "work-business-trades": [("electricians", "elektrycy"), ("plumbers", "hydraulicy"), ("butchers", "rzeźnicy")],
    "work-business-workplace": [("uniforms", "uniformy"), ("business trips", "podróże służbowe"), ("remote work", "praca zdalna")],
    "work-business-job-hunting": [("internships", "staże"), ("references", "referencje")],
    "work-business-company": [("board of directors", "zarząd"), ("franchises", "franczyzy")],
    "work-business-marketing": [("market research", "badania rynku"), ("pricing", "ustalanie cen")],
    "work-business-communication": [("email etiquette", "etykieta mailowa"), ("feedback", "informacje zwrotne")],
    "money-finance-payment": [("tips", "napiwki"), ("refunds", "zwroty pieniędzy"), ("installments", "raty")],
    "money-finance-banking": [("bank charges", "opłaty bankowe"), ("insurance policies", "polisy ubezpieczeniowe")],
    "money-finance-income-taxes": [("audits", "audyty"), ("minimum wage", "płaca minimalna")],
    "money-finance-spending": [("impulse buying", "zakupy pod wpływem impulsu"), ("donations", "darowizny")],
    "money-finance-investing": [("trading", "handel giełdowy"), ("dividends", "dywidendy")],
    "money-finance-currency": [("counterfeit money", "fałszywe pieniądze")],
    "education-learning-school": [("school trips", "wycieczki szkolne"), ("school clubs", "koła zainteresowań"), ("report cards", "świadectwa")],
    "education-learning-university": [("scholarships", "stypendia"), ("theses", "prace dyplomowe"), ("student unions", "samorządy studenckie")],
    "education-learning-studying": [("study groups", "grupy nauki"), ("flashcards", "fiszki")],
    "education-learning-teaching": [("parent meetings", "zebrania z rodzicami")],
    "education-learning-materials": [("calculators", "kalkulatory"), ("globes", "globusy")],
    "education-learning-languages": [("dictionaries", "słowniki"), ("language exams", "egzaminy językowe"), ("cognates", "słowa pokrewne")],
    "health-body-body-parts": [("muscles", "mięśnie"), ("blood", "krew"), ("throat and neck", "gardło i kark")],
    "health-body-illness": [("mental illness", "choroby psychiczne"), ("addictions", "uzależnienia"), ("obesity", "otyłość")],
    "health-body-symptoms": [("nausea", "nudności"), ("rash", "wysypka"), ("chills", "dreszcze")],
    "health-body-treatment": [("vaccination", "szczepienia"), ("dental care", "opieka dentystyczna")],
    "health-body-healthcare": [("ambulances", "karetki pogotowia"), ("nursing", "pielęgniarstwo"), ("elderly care", "opieka nad seniorami")],
    "health-body-lifestyle": [("quitting smoking", "rzucanie palenia"), ("meditation", "medytacja"), ("hydration", "nawodnienie")],
    "nature-environment-plants": [("cacti", "kaktusy"), ("houseplants", "rośliny doniczkowe"), ("weeds", "chwasty")],
    "nature-environment-landscapes": [("caves", "jaskinie"), ("waterfalls", "wodospady"), ("plateaus", "wyżyny")],
    "nature-environment-weather-phenomena": [("heatwaves", "fale upałów"), ("tornadoes", "tornada"), ("monsoons", "monsuny")],
    "nature-environment-ecology": [("national parks", "parki narodowe"), ("endangered species", "gatunki zagrożone"), ("eco products", "produkty ekologiczne")],
    "nature-environment-materials": [("amber", "bursztyn"), ("salt", "sól kamienna")],
    "nature-environment-universe": [("comets and asteroids", "komety i planetoidy"), ("satellites", "satelity")],
    "animals-pets": [("aquarium fish", "ryby akwariowe"), ("animal shelters", "schroniska dla zwierząt")],
    "animals-farm": [("donkeys and mules", "osły i muły"), ("livestock breeding", "hodowla zwierząt")],
    "animals-wild-mammals": [("bats", "nietoperze"), ("badgers and otters", "borsuki i wydry"), ("lynxes", "rysie"), ("elephants", "słonie")],
    "animals-birds": [("pigeons and crows", "gołębie i wrony"), ("penguins", "pingwiny"), ("woodpeckers", "dziecioły")],
    "animals-aquatic": [("octopuses and squids", "ośmiornice i kałamarnice"), ("jellyfish", "meduzy")],
    "animals-insects": [("grasshoppers", "koniki polne i świerszcze"), ("dragonflies", "ważki"), ("earthworms", "dżdżownice")],
    "animals-reptiles": [("crocodiles", "krokodyle"), ("chameleons", "kameleony")],
    "animals-body-behaviour": [("migration", "migracje zwierząt"), ("hibernation", "hibernacja")],
    "science-technology-biology": [("microbiology", "mikrobiologia"), ("ecology science", "ekologia naukowa"), ("photosynthesis", "fotosynteza")],
    "science-technology-chemistry": [("organic chemistry", "chemia organiczna"), ("periodic table", "układ okresowy"), ("gases", "gazy")],
    "science-technology-physics": [("acoustics", "akustyka"), ("nuclear physics", "fizyka jądrowa"), ("waves", "fale")],
    "science-technology-mathematics": [("logic", "logika"), ("graphs", "wykresy"), ("calculations", "obliczenia")],
    "science-technology-astronomy": [("eclipses", "zaćmienia"), ("space telescopes", "teleskopy kosmiczne")],
    "science-technology-engineering": [("robotics", "robotyka")],
    "science-technology-research": [("peer review", "recenzje naukowe")],
    "computing-internet-hardware": [("cables and ports", "kable i złącza"), ("wearables", "urządzenia noszone")],
    "computing-internet-software": [("settings", "ustawienia"), ("installing software", "instalowanie oprogramowania")],
    "computing-internet-web": [("streaming", "streaming"), ("cloud", "chmura obliczeniowa"), ("cookies", "pliki cookies")],
    "computing-internet-programming": [("testing", "testowanie oprogramowania"), ("version control", "kontrola wersji"), ("documentation", "dokumentacja kodu")],
    "computing-internet-security": [("encryption", "szyfrowanie"), ("secure payments", "bezpieczne płatności")],
    "computing-internet-online-communication": [("memes", "memes"), ("profiles", "avatary i profile")],
    "arts-culture-music": [("dancing", "taniec"), ("music lessons", "nauka gry"), ("orchestras", "orkiestry")],
    "arts-culture-visual-arts": [("printmaking", "grafika artystyczna"), ("collage", "kolaż")],
    "arts-culture-literature": [("comics", "komiksy"), ("biographies", "biografie"), ("book clubs", "kluby książki")],
    "arts-culture-film-theatre": [("documentaries", "filmy dokumentalne"), ("opera", "opera"), ("film festivals", "festiwale filmowe")],
    "arts-culture-architecture": [("modern buildings", "nowoczesne budynki")],
    "arts-culture-media": [("podcasts", "podcasty"), ("presenters", "prezenterzy")],
    "arts-culture-events": [("street art", "sztuka uliczna"), ("art auctions", "licytacje sztuki")],
    "sports-games-ball-sports": [("handball", "piłka ręczna"), ("table tennis", "tenis stołowy"), ("rugby", "rugby")],
    "sports-games-athletics": [("gymnastics", "gimnastyka"), ("triathlon", "triathlon")],
    "sports-games-water-winter": [("diving", "nurkowanie"), ("surfing", "surfing"), ("rowing", "wioślarstwo")],
    "sports-games-combat-cycling": [("wrestling", "zapasy"), ("motorsport", "sporty motorowe")],
    "sports-games-fitness": [("pilates", "pilates"), ("personal training", "trening personalny"), ("home workouts", "ćwiczenia domowe")],
    "sports-games-board-card": [("billiards", "bilard"), ("darts", "rzutki"), ("puzzle", "puzzle")],
    "sports-games-video-games": [("mobile games", "gry mobilne")],
    "sports-games-competitions": [("medals", "medale"), ("referees", "sędziowie sportowi"), ("fans", "kibice")],
    "emotions-personality-positive": [("enthusiasm", "entuzjazm"), ("satisfaction", "satysfakcja"), ("affection", "czułość")],
    "emotions-personality-negative": [("frustration", "frustracja"), ("anxiety", "lęk i niepokój"), ("irritation", "irytacja")],
    "emotions-personality-complex": [("awe", "zachwyt"), ("sympathy", "współczucie")],
    "emotions-personality-states": [("motivation", "motywacja"), ("confidence", "pewność siebie"), ("inspiration", "inspiracja")],
    "emotions-personality-attitudes": [("modesty", "skromność"), ("determination", "determinacja"), ("self-discipline", "samodyscyplina")],
    "emotions-personality-coping": [("letting go", "odpuszczanie")],
    "communication-language-speech-acts": [("advice", "porady"), ("warnings", "ostrzeżenia"), ("orders", "rozkazy i polecenia")],
    "communication-language-conversation": [("storytelling", "opowiadanie historii"), ("active listening", "aktywne słuchanie")],
    "communication-language-structure": [("idioms", "idiomy"), ("etymology", "etymologia")],
    "communication-language-writing": [("creative writing", "pisanie kreatywne"), ("diaries", "dzienniki"), ("reviews", "recenzje")],
    "communication-language-media-comm": [("sign language", "język migowy")],
    "communication-language-rhetoric": [("public speaking", "wystąpienia publiczne"), ("humor", "humor")],
    "time-numbers-clock": [("time zones", "strefy czasowe"), ("measuring time", "odmierzanie czasu")],
    "time-numbers-days-months": [("years and decades", "lata i dekady"), ("parts of the day", "pory dnia")],
    "time-numbers-calendar": [("historical dates", "daty historyczne")],
    "time-numbers-quantity": [("amounts", "ilości"), ("sets", "pary i zestawy")],
    "time-numbers-measurement": [("cooking measures", "miary kuchenne")],
    "time-numbers-age-duration": [("temporary", "czasowe i stałe"), ("eternity", "wieczność")],
    "law-politics-legal-system": [("property law", "prawo własności"), ("contract law", "umowy prawne")],
    "law-politics-crime": [("cybercrime", "przestępczość komputerowa"), ("smuggling", "przemyt"), ("vandalism", "wandalizm")],
    "law-politics-government": [("local government", "samorząd lokalny"), ("political parties", "partie polityczne"), ("referendums", "referenda")],
    "law-politics-policy": [("education policy", "polityka edukacyjna")],
    "law-politics-citizenship": [("refugees", "uchodźcy"), ("civil registries", "urzędy stanu cywilnego")],
    "industry-crafts-manufacturing": [("3d printing", "drukowanie 3D"), ("automation", "automatyzacja"), ("industrial robots", "roboty przemysłowe")],
    "industry-crafts-materials": [("rubber", "guma"), ("paper industry", "przemysł papierniczy"), ("leather industry", "przemysł skórzany")],
    "industry-crafts-construction": [("demolition", "rozbiórki"), ("decorating", "malowanie i wykańczanie"), ("concrete", "beton")],
    "industry-crafts-agriculture": [("beekeeping", "pszczelarstwo"), ("greenhouses", "szklarnie"), ("tractors", "ciągniki")],
    "industry-crafts-energy": [("hydro power", "energia wodna"), ("coal mining", "górnictwo węgla"), ("wind farms", "farmy wiatrowe")],
    "industry-crafts-logistics": [("postal services", "usługi pocztowe")],
    "industry-crafts-crafts-services": [("blacksmithing", "kowalstwo"), ("weaving", "plecionkarstwo")],
    "general-core": [("colours", "kolory"), ("shapes", "kształty"), ("sizes", "rozmiary"), ("materials general", "materiały"),
                     ("senses", "zmysły"), ("sounds general", "dźwięki"), ("positions and directions", "położenia i kierunki"),
                     ("opposites", "przeciwieństwa"), ("collocations", "kolokacje"), ("proverbs", "przysłowia")],
}


def _slugify(text: str) -> str:
    s = text.strip().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def _build() -> Tuple[List[dict], Dict[str, dict]]:
    """Build flat node list + lookup dicts (all three levels)."""
    # merge the extra batch first (validate keys!)
    sub_slugs = {s[0] for _d, _e, _p, subs in TAXONOMY for s in subs}
    unknown = set(EXTRA_LEAVES) - sub_slugs
    if unknown:
        raise ValueError(f"EXTRA_LEAVES reference unknown subcategories: {sorted(unknown)}")
    merged: Dict[str, List[Tuple[str, str]]] = {}
    for _d, _e, _p, subs in TAXONOMY:
        for s_slug, _s_en, _s_pl, leaves in subs:
            merged[s_slug] = list(leaves) + EXTRA_LEAVES.get(s_slug, [])

    flat: List[dict] = []
    by_slug: Dict[str, dict] = {}
    for d_slug, d_en, d_pl, subcats in TAXONOMY:
        d_node = {"slug": d_slug, "nameEn": d_en, "namePl": d_pl, "level": 1,
                  "parentSlug": None}
        flat.append(d_node)
        by_slug[d_slug] = d_node
        for s_slug, s_en, s_pl, _leaves in subcats:
            s_node = {"slug": s_slug, "nameEn": s_en, "namePl": s_pl, "level": 2,
                      "parentSlug": d_slug}
            flat.append(s_node)
            by_slug[s_slug] = s_node
            for leaf_en, leaf_pl in merged[s_slug]:
                l_slug = f"{s_slug}-{_slugify(leaf_en)}"
                if l_slug in by_slug:
                    raise ValueError(f"duplicate leaf slug: {l_slug}")
                l_node = {"slug": l_slug, "nameEn": leaf_en, "namePl": leaf_pl,
                          "level": 3, "parentSlug": s_slug}
                flat.append(l_node)
                by_slug[l_slug] = l_node
    return flat, by_slug


NODES, NODES_BY_SLUG = _build()
LEAF_SLUGS: List[str] = sorted(n["slug"] for n in NODES if n["level"] == 3)
GENERAL_LEAF = "general-core-general"
DOMAIN_SLUGS: List[str] = sorted(n["slug"] for n in NODES if n["level"] == 1)

# ---------------------------------------------------------------------------
# LEAF_KEYWORDS — explicit classifier patterns per leaf.
# Patterns are matched case-insensitively with word-start boundary against
# "lemma + definition + translations".  Polish stems are included deliberately:
# FreeDict senses usually have no English definition, so Polish translations
# are the strongest signal.  Leaves not listed here fall back to auto-derived
# patterns from their English name (see keywords_for_leaf).
# ---------------------------------------------------------------------------

LEAF_KEYWORDS: Dict[str, List[str]] = {
    # everyday-life
    "everyday-life-daily-routines-waking-up": ["wake up", "wake", "alarm", "get up", "budz"],
    "everyday-life-daily-routines-sleeping": ["sleep", "nap", "dream", "snore", "asleep", "sn", "spać", "drzem"],
    "everyday-life-daily-routines-hygiene": ["wash", "shower", "brush", "bathe", "toilet", "soap", "myć", "kąp"],
    "everyday-life-daily-routines-getting-dressed": ["dress", "wear", "put on", "clothe", "zip"],
    "everyday-life-daily-routines-housework": ["chores", "vacuum", "laundry", "iron", "tidy", "sprząt", "prasow"],
    "everyday-life-daily-routines-errands": ["errand", "post office", "pick up", "drop off"],
    "everyday-life-daily-routines-free-time": ["leisure", "hobby", "spare time", "wolny czas"],
    "everyday-life-daily-routines-rest": ["rest", "relax", "lounge", "odpoczy"],
    "everyday-life-personal-objects-wallets-and-purses": ["wallet", "purse", "portfe"],
    "everyday-life-personal-objects-keys": ["key", "klucz"],
    "everyday-life-personal-objects-glasses": ["spectacles", "glasses", "okular"],
    "everyday-life-personal-objects-watches": ["wristwatch", "watch", "zegare"],
    "everyday-life-personal-objects-phones": ["phone", "smartphone", "dial", "telefon"],
    "everyday-life-personal-objects-bags-and-backpacks": ["bag", "backpack", "handbag", "satchel", "torb", "plecak"],
    "everyday-life-personal-objects-umbrellas": ["umbrella", "parasol"],
    "everyday-life-personal-objects-cosmetics": ["lipstick", "makeup", "perfume", "cosmetic", "deodorant", "szampon", "kosmet"],
    "everyday-life-shopping-shops": ["shop", "store", "boutique", "kiosk", "sklep"],
    "everyday-life-shopping-paying": ["pay", "checkout", "receipt", "cashier", "płaci", "płatno"],
    "everyday-life-shopping-prices": ["price", "cost", "expensive", "cheap", "cen"],
    "everyday-life-shopping-groceries": ["groceries", "grocer", "spożyw"],
    "everyday-life-shopping-markets": ["market", "flea market", "bazaar", "targ", "bazar"],
    "everyday-life-shopping-discounts": ["discount", "sale", "bargain", "coupon", "rabat", "zniżk"],
    "everyday-life-food-meals-breakfast": ["breakfast", "śniadani"],
    "everyday-life-food-meals-lunch": ["lunch", "obiad"],
    "everyday-life-food-meals-dinner": ["dinner", "supper", "kolac"],
    "everyday-life-food-meals-snacks": ["snack", "przekąsk"],
    "everyday-life-food-meals-dining-out": ["restaurant", "cafe", "menu", "waiter", "restaurac"],
    "everyday-life-food-meals-cooking": ["cook", "boil", "fry", "roast", "stir", "simmer", "gotow"],
    "everyday-life-food-meals-baking": ["bake", "oven", "dough", "knead", "piecz"],
    "everyday-life-weather-seasons-sun-and-heat": ["sun", "shine", "heat", "hot", "słoń", "upał"],
    "everyday-life-weather-seasons-rain": ["rain", "drizzle", "downpour", "wet", "deszcz", "mokr"],
    "everyday-life-weather-seasons-snow-and-ice": ["snow", "ice", "frost", "sleet", "śnie", "lód", "lodow"],
    "everyday-life-weather-seasons-wind-and-storms": ["wind", "storm", "thunder", "lightning", "gale", "wiatr", "burz", "grzmot"],
    "everyday-life-weather-seasons-clouds-and-fog": ["cloud", "fog", "mist", "overcast", "chmur", "mgł"],
    "everyday-life-weather-seasons-spring": ["spring", "wiosn"],
    "everyday-life-weather-seasons-summer": ["summer", "lato", "letni"],
    "everyday-life-weather-seasons-autumn": ["autumn", "fall", "jesie"],
    "everyday-life-weather-seasons-winter": ["winter", "zim"],
    "everyday-life-clothing-fashion-tops": ["shirt", "blouse", "t-shirt", "sweater", "jumper", "top", "koszul"],
    "everyday-life-clothing-fashion-bottoms": ["trousers", "pants", "skirt", "jeans", "shorts", "spodni", "spódn"],
    "everyday-life-clothing-fashion-outerwear": ["coat", "jacket", "raincoat", "cloak", "płaszcz", "kurtk"],
    "everyday-life-clothing-fashion-footwear": ["shoe", "boot", "sandal", "slipper", "but"],
    "everyday-life-clothing-fashion-accessories": ["scarf", "belt", "glove", "hat", "cap", "tie", "szal", "czapk", "rękawi"],
    "everyday-life-clothing-fashion-fabrics": ["cotton", "wool", "silk", "linen", "fabric", "denim", "leather", "bawełn", "wełn", "jedwab"],
    "everyday-life-clothing-fashion-jewelry": ["ring", "necklace", "bracelet", "earring", "jewel", "gem", "diamond", "biżuter", "pierścio"],
    "everyday-life-celebrations-birthdays": ["birthday", "urodzin"],
    "everyday-life-celebrations-weddings": ["wedding", "bride", "groom", "marry", "ślub", "wesele", "pani młoda"],
    "everyday-life-celebrations-christmas": ["christmas", "xmas", "santa", "wigili", "bożego narodzenia"],
    "everyday-life-celebrations-easter": ["easter", "wielkanoc"],
    "everyday-life-celebrations-parties": ["party", "celebrate", "celebration", "bal", "impr", "świętow"],
    "everyday-life-celebrations-gifts": ["gift", "present", "prezent"],
    # people-society
    "people-society-family-parents": ["mother", "father", "mom", "dad", "parent", "matka", "ojciec", "rodzic"],
    "people-society-family-siblings": ["brother", "sister", "sibling", "brat", "siostr"],
    "people-society-family-grandparents": ["grandmother", "grandfather", "grandma", "grandpa", "babcia", "dziadk"],
    "people-society-family-marriage": ["husband", "wife", "spouse", "marriage", "mąż", "żon", "małżon"],
    "people-society-family-children": ["child", "kid", "son", "daughter", "baby", "toddler", "dzieck", "syn", "córk"],
    "people-society-family-relatives": ["aunt", "uncle", "nephew", "niece", "cousin", "relative", "ciotk", "wuj", "kuzyn", "krewn"],
    "people-society-relationships-friendship": ["friend", "buddy", "companion", "przyjaci", "koleg"],
    "people-society-relationships-love": ["love", "romance", "kiss", "hug", "miło", "całus", "pocałunek"],
    "people-society-relationships-conflict": ["quarrel", "argue", "argument", "fight", "dispute", "kłótn", "kłóci", "spór"],
    "people-society-relationships-trust": ["trust", "believe", "rely", "zaufan"],
    "people-society-appearance-face": ["face", "cheek", "chin", "forehead", "eyebrow", "twarz", "policzk", "brod"],
    "people-society-appearance-hair": ["hair", "braid", "curl", "bald", "włos", "kołtun"],
    "people-society-appearance-body-shape": ["slim", "fat", "thin", "plump", "figure", "chud", "grub", "tłust", "sylwetk"],
    "people-society-appearance-skin": ["skin", "freckle", "wrinkle", "complexion", "skór", "zmarszczk"],
    "people-society-appearance-beauty": ["beautiful", "pretty", "handsome", "ugly", "beautifulness", "piękn", "brzydk"],
    "people-society-personality-kindness": ["kind", "gentle", "caring", "łagodn", "życzliw"],
    "people-society-personality-honesty": ["honest", "sincere", "truthful", "fair", "uczciw", "szcer"],
    "people-society-personality-courage": ["brave", "courage", "bold", "odważ", "dziel"],
    "people-society-personality-stubbornness": ["stubborn", "upart"],
    "people-society-personality-cheerfulness": ["cheerful", "merry", "jolly", "wesoł", "wesół"],
    "people-society-personality-shyness": ["shy", "timid", "bashful", "nieśmiał", "wstydliw"],
    "people-society-personality-generosity": ["generous", "hojny", "szczodr"],
    "people-society-social-groups-community": ["community", "society", "społecze", "społeczn"],
    "people-society-social-groups-neighbours": ["neighbour", "neighbor", "sąsiad"],
    "people-society-social-groups-crowds": ["crowd", "mob", "tłum"],
    "people-society-life-stages-birth": ["born", "birth", "narodzin", "urodz"],
    "people-society-life-stages-childhood": ["childhood", "dzieciństw"],
    "people-society-life-stages-adolescence": ["teenager", "adolescent", "youth", "nastolatek", "młodzie"],
    "people-society-life-stages-old-age": ["elderly", "old", "aged", "senior", "star", "stary"],
    "people-society-life-stages-death": ["death", "die", "dead", "funeral", "grave", "śmier", "umrze", "pogrzeb", "grób"],
    # food-drink
    "food-drink-fruits-apples-and-pears": ["apple", "pear", "jabłk", "gruszk"],
    "food-drink-fruits-citrus": ["orange", "lemon", "lime", "grapefruit", "citrus", "pomarańcz", "cytryn", "grejpfrut"],
    "food-drink-fruits-berries": ["berry", "strawberry", "raspberry", "blueberry", "currant", "malin", "truskawk", "jagod", "porzeczk"],
    "food-drink-fruits-stone-fruits": ["peach", "plum", "cherry", "apricot", "brzoskwi", "śliwk", "wiśni", "czereśn"],
    "food-drink-fruits-tropical-fruits": ["banana", "mango", "pineapple", "kiwi", "pomegranate", "banan", "ananas", "mango"],
    "food-drink-fruits-melons": ["melon", "watermelon", "arbuz", "melon"],
    "food-drink-fruits-dried-fruits": ["raisin", "dried", "prune", "susz"],
    "food-drink-vegetables-root-vegetables": ["carrot", "potato", "beet", "radish", "turnip", "marchew", "ziemniak", "kartofl", "burak"],
    "food-drink-vegetables-leafy-vegetables": ["lettuce", "cabbage", "spinach", "kale", "sałat", "kapust", "szpinak"],
    "food-drink-vegetables-alliums": ["onion", "garlic", "leek", "chive", "cebul", "czosnek", "por"],
    "food-drink-vegetables-legumes": ["bean", "pea", "lentil", "chickpea", "fasol", "groch", "soczewic"],
    "food-drink-vegetables-squash": ["pumpkin", "squash", "zucchini", "cucumber", "dyni", "cukini", "ogórk", "ogórek"],
    "food-drink-vegetables-mushrooms": ["mushroom", "fungus", "grzyb"],
    "food-drink-vegetables-herbs": ["parsley", "dill", "basil", "mint", "herb", "pietrusz", "koper", "bazyl", "mięt"],
    "food-drink-meat-fish-poultry": ["chicken", "turkey", "duck", "goose", "kurczak", "indyk", "kacz", "gęs"],
    "food-drink-meat-fish-beef": ["beef", "veal", "wołow", "cielęc"],
    "food-drink-meat-fish-pork": ["pork", "ham", "bacon", "wieprz", "szynk", "bekon"],
    "food-drink-meat-fish-lamb-and-game": ["lamb", "mutton", "venison", "game", "jagnię", "baranin", "dziczyzn"],
    "food-drink-meat-fish-fish": ["fish", "salmon", "tuna", "cod", "herring", "trout", "carp", "ryb", "łoso", "śledź", "pstrąg", "karp"],
    "food-drink-meat-fish-seafood": ["shrimp", "prawn", "lobster", "crab", "oyster", "mussel", "calamari", "krewetk", "homar", "krab", "ostryg"],
    "food-drink-meat-fish-cured-meats": ["sausage", "salami", "kielbasa", " kiełbas"],
    "food-drink-dairy-eggs-milk": ["milk", "mleko", "mleczn"],
    "food-drink-dairy-eggs-cheese": ["cheese", "ser"],
    "food-drink-dairy-eggs-yoghurt": ["yogurt", "yoghurt", "kefir", "jogurt"],
    "food-drink-dairy-eggs-butter-and-cream": ["butter", "cream", "masło", "śmietan"],
    "food-drink-dairy-eggs-eggs": ["egg", "jajo", "jajk", "omlet"],
    "food-drink-grains-baking-bread": ["bread", "roll", "bun", "loaf", "toast", "chleb", "bułk", "kromk"],
    "food-drink-grains-baking-cakes": ["cake", "gateau", "torte", "ciast", "tort"],
    "food-drink-grains-baking-pasta": ["pasta", "noodle", "spaghetti", "macaroni", "makaron"],
    "food-drink-grains-baking-rice-and-cereals": ["rice", "oat", "barley", "buckwheat", "muesli", "ryż", "owsian", "gryczan", "kasza"],
    "food-drink-grains-baking-flour": ["flour", "mąk"],
    "food-drink-grains-baking-cookies": ["cookie", "biscuit", "cracker", "ciasteczk"],
    "food-drink-sweets-snacks-chocolate": ["chocolate", "cocoa", "czekolad", "kakao"],
    "food-drink-sweets-snacks-candy": ["candy", "sweet", "lollipop", "caramel", "cukierk", "lizak", "karmel"],
    "food-drink-sweets-snacks-ice-cream": ["ice cream", "lody", "lodziar"],
    "food-drink-sweets-snacks-nuts": ["nut", "almond", "walnut", "hazelnut", "peanut", "cashew", "orzech"],
    "food-drink-sweets-snacks-jam-and-honey": ["jam", "marmalade", "honey", "dżem", "marmolad", "miód", "miodow"],
    "food-drink-beverages-water": ["water", "woda", "wodny"],
    "food-drink-beverages-coffee": ["coffee", "espresso", "kawa", "kawiarn"],
    "food-drink-beverages-tea": ["tea", "herbat"],
    "food-drink-beverages-juice": ["juice", "sok"],
    "food-drink-beverages-soft-drinks": ["lemonade", "soda", "cola", "fizzy", "napój gazowany", "oranżad"],
    "food-drink-beverages-beer": ["beer", "ale", "lager", "piwo", "browar"],
    "food-drink-beverages-wine": ["wine", "champagne", "wino", "szampan", "winogr"],
    "food-drink-beverages-spirits": ["vodka", "whisky", "rum", "gin", "brandy", "wódk", "likier"],
    "food-drink-condiments-salt-and-pepper": ["salt", "pepper", "sól", "pieprz"],
    "food-drink-condiments-spices": ["spice", "cinnamon", "ginger", "paprika", "cumin", "przypraw", "cynamon", "imbir"],
    "food-drink-condiments-sauces": ["sauce", "gravy", "ketchup", "mayonnaise", "mustard", "sos", "musztard", "majonez"],
    "food-drink-condiments-oils": ["oil", "olej", "oliw"],
    "food-drink-condiments-sugar": ["sugar", "cukier"],
    # home-living
    "home-living-rooms-kitchen": ["kitchen", "kuchenn", "kuchni"],
    "home-living-rooms-bathroom": ["bathroom", "bath", "shower room", "łazienk", "wanna"],
    "home-living-rooms-bedroom": ["bedroom", "sypial"],
    "home-living-rooms-living-room": ["living room", "lounge", "salon", "pokój"],
    "home-living-rooms-garden-and-balcony": ["garden", "balcony", "terrace", "lawn", "ogród", "ogrodow", "balkon", "taras"],
    "home-living-rooms-attic-and-basement": ["attic", "loft", "basement", "cellar", "strych", "poddasz", "piwnic"],
    "home-living-furniture-seating": ["chair", "armchair", "sofa", "couch", "stool", "bench", "krzesł", "fotel", "kanap", "sof", "taboret"],
    "home-living-furniture-tables": ["table", "desk", "stół", "biurk"],
    "home-living-furniture-beds": ["bed", "bunk", "crib", "cradle", "łóżk", "kołys"],
    "home-living-furniture-storage-furniture": ["wardrobe", "cupboard", "shelf", "drawer", "dresser", "szaf", "półk", "szuflad", "komod"],
    "home-living-appliances-laundry-appliances": ["washing machine", "dryer", "iron", "pralk", "pras"],
    "home-living-appliances-kitchen-appliances": ["fridge", "refrigerator", "freezer", "microwave", "kettle", "toaster", "blender", "lodówk", "zamraża", "czajnik", "toster"],
    "home-living-appliances-cleaning-devices": ["vacuum cleaner", "mop", "broom", "odkurz"],
    "home-living-appliances-heating-and-cooling": ["heater", "radiator", "air conditioning", "fan", "kotel", "grzejnik"],
    "home-living-tableware-dishes": ["plate", "bowl", "dish", "saucer", "talerz", "misk"],
    "home-living-tableware-glasses-and-cups": ["glass", "cup", "mug", "szklank", "kubk"],
    "home-living-tableware-cutlery": ["fork", "knife", "spoon", "cutlery", "widelec", "nóż", "łyżk"],
    "home-living-tableware-pots-and-pans": ["pot", "pan", "saucepan", "wok", "garnek", "pateln", "rondel"],
    "home-living-tableware-containers": ["container", "jar", "box", "flask", "słoik", "puszk"],
    "home-living-cleaning-waste": ["rubbish", "garbage", "trash", "waste", "bin", "śmie", "odpad"],
    "home-living-structure-doors-and-windows": ["door", "window", "gate", "drzwi", "okno", "bram"],
    "home-living-structure-roof": ["roof", "chimney", "gutter", "dach", "komin"],
    "home-living-structure-stairs": ["stairs", "staircase", "ladder", "schod", "drabin"],
    "home-living-structure-fireplace": ["fireplace", "hearth", "kominek"],
    "home-living-tools-hand-tools": ["hammer", "screwdriver", "saw", "wrench", "spanner", "pliers", "młot", "śrubokręt", "pił", "klucz płaski"],
    "home-living-tools-fasteners": ["nail", "screw", "bolt", "nut", "gwoźdź", "gwóźdź", "śrub"],
    "home-living-tools-paints": ["paint", "varnish", "brush", "farb", "lakier"],
    # travel-transport
    "travel-transport-road-vehicles-cars": ["car", "automobile", "saloon", "hatchback", "samochód", "aut"],
    "travel-transport-road-vehicles-bicycles": ["bicycle", "bike", "cycle", "rower"],
    "travel-transport-road-vehicles-motorcycles": ["motorcycle", "motorbike", "scooter", "motocykl", "motor"],
    "travel-transport-road-vehicles-trucks-and-vans": ["truck", "lorry", "van", "ciężarówk", "bus"],
    "travel-transport-road-vehicles-buses": ["bus", "coach", "autobus"],
    "travel-transport-rail-air-water-trains": ["train", "railway", "tram", "subway", "underground", "metro", "pociąg", "kolej", "tramwaj"],
    "travel-transport-rail-air-water-planes": ["plane", "aircraft", "airplane", "jet", "flight", "samolot", "lot"],
    "travel-transport-rail-air-water-ships-and-boats": ["ship", "boat", "yacht", "ferry", "canoe", "statek", "łódk", "łodź", "jacht", "prom"],
    "travel-transport-rail-air-water-airports": ["airport", "terminal", "lotnisk"],
    "travel-transport-rail-air-water-stations": ["station", "platform", "dworc", "stacyj", "peron"],
    "travel-transport-planning-tickets": ["ticket", "fare", "bilet"],
    "travel-transport-planning-luggage": ["luggage", "suitcase", "baggage", "backpack", "bagaż", "walizk"],
    "travel-transport-planning-accommodation": ["hotel", "hostel", "motel", "guesthouse", "hotel", "nocleg", "kwater"],
    "travel-transport-planning-bookings": ["book", "reserve", "reservation", "rezerwac"],
    "travel-transport-planning-passports-and-visas": ["passport", "visa", "paszport", "wiz"],
    "travel-transport-planning-maps": ["map", "atlas", "map", "atlas"],
    "travel-transport-directions-turning": ["turn", "left", "right", "corner", "skrę"],
    "travel-transport-directions-distance": ["distance", "far", "near", "mile", "kilometre", "odległ"],
    "travel-transport-directions-speed": ["speed", "fast", "slow", "prędko", "szybk"],
    "travel-transport-infrastructure-roads": ["road", "street", "highway", "motorway", "lane", "drog", "ulic", "autostrad", "szos"],
    "travel-transport-infrastructure-bridges-and-tunnels": ["bridge", "tunnel", "most", "tunel"],
    "travel-transport-infrastructure-traffic-signs": ["sign", "traffic light", "crossroad", "znak", "skrzyżowani"],
    "travel-transport-infrastructure-fuel-stations": ["petrol", "gas station", "fuel", "diesel", "benzyn", "stacja paliw", "paliw"],
    "travel-transport-tourism-sightseeing": ["sightseeing", "tourist", "landmark", "zwiedz", "turyst"],
    "travel-transport-tourism-beaches": ["beach", "seaside", "coast", "plaż", "wybrzeż"],
    "travel-transport-tourism-camping": ["camp", "tent", "kempin", "namiot"],
    "travel-transport-tourism-souvenirs": ["souvenir", "pamiątk"],
    # work-business
    "work-business-white-collar-management": ["manager", "director", "supervisor", "executive", "boss", "kierownik", "dyrektor", "szef"],
    "work-business-white-collar-office-staff": ["clerk", "secretary", "assistant", "receptionist", "urzędnik", "sekretar"],
    "work-business-white-collar-engineering-professions": ["engineer", "architect", "surveyor", "inżynier", "architekt"],
    "work-business-white-collar-law-professions": ["lawyer", "solicitor", "barrister", "attorney", "notary", "adwokat", "prawnik", "notari"],
    "work-business-white-collar-medicine-professions": ["doctor", "physician", "surgeon", "dentist", "vet", "lekarz", "chirurg", "dentyst", "weterynarz"],
    "work-business-white-collar-teaching-professions": ["teacher", "tutor", "lecturer", "professor", "nauczyciel", "wykładowc", "profesor"],
    "work-business-white-collar-media-professions": ["journalist", "reporter", "editor", "photographer", "dziennikarz", "reporter", "fotograf"],
    "work-business-trades-construction-trades": ["builder", "bricklayer", "roofer", "murarz", "budowlan"],
    "work-business-trades-mechanics": ["mechanic", "fitter", "mechanik"],
    "work-business-trades-tailors": ["tailor", "seamstress", "krawiec", "krawiect"],
    "work-business-trades-chefs": ["chef", "cook", "kucharz"],
    "work-business-trades-hairdressers": ["hairdresser", "barber", "fryzjer"],
    "work-business-trades-farmers": ["farmer", "peasant", "rolnik"],
    "work-business-workplace-meetings": ["meeting", "conference", "briefing", "spotkan", "narad"],
    "work-business-workplace-deadlines": ["deadline", "due date", "termin"],
    "work-business-workplace-shifts": ["shift", "overtime", "zmian"],
    "work-business-workplace-colleagues": ["colleague", "coworker", "co-worker", "employer", "employee", "współpracownik", "pracownik", "pracodawc"],
    "work-business-job-hunting-applications": ["apply", "application", "cv", "resume", "podani", "aplikacj"],
    "work-business-job-hunting-interviews": ["interview", "rozmowa kwalifikacyjn"],
    "work-business-job-hunting-contracts": ["contract", "umow"],
    "work-business-job-hunting-promotion": ["promotion", "raise", "career", "awans", "karier"],
    "work-business-company-departments": ["department", "hr", "accounting", "dział"],
    "work-business-marketing-advertising": ["advertise", "advertisement", "ad", "commercial", "reklam"],
    "work-business-marketing-customers": ["customer", "client", "klient"],
    "work-business-marketing-deals": ["deal", "sale", "transaction", "hande", "transakcj", "sprzedaż", "handel"],
    "work-business-communication-presentations": ["presentation", "slides", "prezentacj"],
    "work-business-communication-negotiations": ["negotiate", "negotiation", "negocjacj", "targowa"],
    "work-business-communication-reports": ["report", "raport"],
    # money-finance
    "money-finance-payment-cash": ["cash", "coin", "banknote", "note", "bill", "gotówk", "monet", "banknot"],
    "money-finance-payment-cards": ["credit card", "debit card", "card", "karta"],
    "money-finance-payment-transfers": ["transfer", "wire", "przel"],
    "money-finance-banking-accounts": ["account", "deposit", "konto", "depozyt"],
    "money-finance-banking-loans": ["loan", "credit", "borrow", "kredyt", "pożycz", "pożyczk"],
    "money-finance-banking-savings": ["save", "savings", "oszczędz"],
    "money-finance-banking-interest-rates": ["interest", "rate", "oprocentowani", "odsetk"],
    "money-finance-banking-mortgages": ["mortgage", "hipotek"],
    "money-finance-income-taxes-salary": ["salary", "payroll", "pensj"],
    "money-finance-income-taxes-wages": ["wage", "pay", "earn", "płac", "zarobk", "zarabia"],
    "money-finance-income-taxes-taxes": ["tax", "podatk"],
    "money-finance-income-taxes-pensions": ["pension", "retirement", "emeryt"],
    "money-finance-spending-bills": ["bill", "invoice", "utility", "rachunek", "faktur"],
    "money-finance-spending-debts": ["debt", "owe", "dług", "winien"],
    "money-finance-investing-stocks": ["stock", "share", "akcj"],
    "money-finance-investing-real-estate": ["estate", "property", "nieruchomoś"],
    "money-finance-currency-coins-and-notes": ["coin", "penny", "cent", "monet"],
    "money-finance-currency-exchange-rates": ["exchange", "currency", "kurs", "wymian"],
    "money-finance-currency-foreign-currency": ["dollar", "euro", "pound", "zloty", "złot", "dolar", "euro"],
    "money-finance-payment-cheques": ["cheque", "check", "czek"],
    "money-finance-spending-budgeting": ["budget", "budżet"],
    # education-learning
    "education-learning-school-primary-school": ["primary school", "elementary", "podstawow"],
    "education-learning-school-secondary-school": ["secondary school", "high school", "gymnasium", "liceum", "średni"],
    "education-learning-school-school-subjects": ["maths", "mathematics", "history", "biology", "chemistry", "geography", "physics", "subject", "matematyk", "histori", "biolog", "chemi", "geografi", "fizyk", "przedmiot"],
    "education-learning-school-timetables": ["timetable", "schedule", "plan lekcji", "harmonogram"],
    "education-learning-school-school-buildings": ["school", "szkoł"],
    "education-learning-university-lectures": ["lecture", "seminar", "wykład", "seminar"],
    "education-learning-university-degrees": ["degree", "diploma", "bachelor", "master", "phd", "dyplom", "mgr", "licencjat"],
    "education-learning-university-campus": ["campus", "university", "college", "uniwersytet", "studia"],
    "education-learning-studying-homework": ["homework", "assignment", "prac domow", "zadani"],
    "education-learning-studying-exams": ["exam", "test", "quiz", "egzamin", "sprawdzian"],
    "education-learning-studying-notes": ["note", "notatk"],
    "education-learning-teaching-teachers": ["teacher", "tutor", "nauczyciel", "wychowawc"],
    "education-learning-teaching-lessons": ["lesson", "class", "lekcj", "zajęci"],
    "education-learning-teaching-grading": ["grade", "mark", "assess", "ocen"],
    "education-learning-materials-books": ["book", "textbook", "notebook", "książk", "podręcznik", "zeszyt"],
    "education-learning-materials-stationery": ["pen", "pencil", "eraser", "ruler", "paper", "crayon", "długopis", "ołówek", "gumk", "linijk", "kredk"],
    "education-learning-materials-boards": ["blackboard", "whiteboard", "chalk", "tablic"],
    "education-learning-materials-backpacks": ["backpack", "satchel", "plecak"],
    "education-learning-languages-vocabulary": ["vocabulary", "word", "słownictwo", "słówk"],
    "education-learning-languages-grammar": ["grammar", "syntax", "gramatyk", "składni"],
    "education-learning-languages-pronunciation": ["pronunciation", "accent", "wymow"],
    "education-learning-languages-fluency": ["fluent", "fluency", "płynn"],
    # health-body
    "health-body-body-parts-head-and-face": ["head", "face", "eye", "ear", "nose", "mouth", "lip", "tooth", "tongue", "głowa", "twarz", "oko", "ucho", "nos", "usta", "warg", "ząb", "zęb", "język"],
    "health-body-body-parts-torso": ["chest", "back", "waist", "belly", "abdomen", "klatk", "pier", "plec", "tali", "brzuch"],
    "health-body-body-parts-limbs": ["arm", "hand", "finger", "leg", "foot", "toe", "elbow", "knee", "ręk", "ręka", "palec", "nog", "stop", "łokie", "kolano"],
    "health-body-body-parts-internal-organs": ["heart", "lung", "liver", "kidney", "stomach", "brain", "serc", "płuc", "wątr", "nerk", "żołąd", "mózg"],
    "health-body-body-parts-bones-and-joints": ["bone", "skull", "rib", "spine", "joint", "koś", "czasz", "żeb", "kręgosłup", "staw"],
    "health-body-body-parts-skin-hair-nails": ["skin", "nail", "hair", "skór", "paznok", "włos"],
    "health-body-illness-common-illnesses": ["cold", "flu", "headache", "catarrh", "katar", "gryp", "przeziębien"],
    "health-body-illness-chronic-diseases": ["diabetes", "asthma", "cancer", "disease", "cukrzyc", "astm", "nowotwór", "rak", "chorob"],
    "health-body-illness-infections": ["infection", "virus", "bacteria", "infekcj", "wirus", "bakteri"],
    "health-body-illness-allergies": ["allergy", "allergic", "alergi"],
    "health-body-illness-injuries": ["wound", "injury", "cut", "bruise", "burn", "fracture", "ranna", "ran", "skalecz", "siniak", "oparze", "złamanie"],
    "health-body-symptoms-pain": ["pain", "ache", "hurt", "ból", "bole"],
    "health-body-symptoms-fever": ["fever", "temperature", "hot", "gorączk", "temperatur"],
    "health-body-symptoms-coughing": ["cough", "sneeze", "kasze", "kich"],
    "health-body-symptoms-fatigue": ["tired", "exhausted", "fatigue", "zmęczon", "zmęcz"],
    "health-body-treatment-medication": ["medicine", "pill", "tablet", "drug", "dose", "lek", "tabletk", "dawka"],
    "health-body-treatment-surgery": ["surgery", "operation", "operacj", "chirurg"],
    "health-body-treatment-therapy": ["therapy", "treatment", "rehabilitation", "terapi", "leczen", "rehabilitacj"],
    "health-body-treatment-first-aid": ["first aid", "bandage", "plaster", "opatrun", "gips", "bandaż"],
    "health-body-healthcare-doctors": ["doctor", "nurse", "patient", "lekarz", "pielęgniark", "pacjent"],
    "health-body-healthcare-hospitals": ["hospital", "clinic", "ward", "szpital", "przychodni", "klinik"],
    "health-body-healthcare-pharmacies": ["pharmacy", "chemist", "apteka"],
    "health-body-healthcare-appointments": ["appointment", "wizyt"],
    "health-body-lifestyle-diets": ["diet", "nutrition", "dieta", "odżywia"],
    # nature-environment
    "nature-environment-plants-flowers": ["flower", "rose", "tulip", "blossom", "bloom", "kwiat", "róż", "tulipan"],
    "nature-environment-plants-trees": ["tree", "oak", "pine", "birch", "maple", "drzew", "dąb", "dębow", "sosn", "brzoz", "klon"],
    "nature-environment-plants-bushes": ["bush", "shrub", "hedge", "krzak", "krzew", "żywopłot"],
    "nature-environment-plants-grasses": ["grass", "lawn", "traw"],
    "nature-environment-plants-crops": ["crop", "wheat", "rye", "harvest", "field", "zboż", "pszenic", "żyt", "zbior", "pole", "plon"],
    "nature-environment-landscapes-mountains": ["mountain", "hill", "peak", "summit", "cliff", "gór", "wznię", "szczyt", "urwisk"],
    "nature-environment-landscapes-valleys": ["valley", "canyon", "gorg", "dolin", "wąwóz"],
    "nature-environment-landscapes-forests": ["forest", "wood", "woods", "jungle", "las", "bó", "puszcz", "dżungl"],
    "nature-environment-landscapes-deserts": ["desert", "oasis", "dune", "pustyn", "wydmy"],
    "nature-environment-landscapes-rivers-and-lakes": ["river", "lake", "stream", "creek", "pond", "rzek", "jezior", "strumie", "staw"],
    "nature-environment-landscapes-sea-and-coast": ["sea", "ocean", "shore", "coast", "wave", "mor", "ocean", "brzeg", "wybrzeż", "fal"],
    "nature-environment-landscapes-islands": ["island", "isle", "wysp"],
    "nature-environment-ecology-pollution": ["pollution", "smog", "litter", "zanieczyszcz", "smog"],
    "nature-environment-ecology-recycling": ["recycle", "recycling", "sort", "recyklin", "selekcj"],
    "nature-environment-ecology-conservation": ["conservation", "protect", "nature reserve", "ochron"],
    "nature-environment-ecology-climate-change": ["climate", "global warming", "klimat", "ocieplen"],
    "nature-environment-materials-wood": ["wood", "timber", "log", "drewn", "drzew"],
    "nature-environment-materials-stone": ["stone", "rock", "granite", "marble", "kamy", "kamyk", "kamie", "granit", "marmur", "skał"],
    "nature-environment-materials-clay": ["clay", "mud", "glin", "błot"],
    "nature-environment-materials-sand": ["sand", "piask"],
    "nature-environment-materials-coal": ["coal", "charcoal", "węgiel"],
    "nature-environment-materials-minerals": ["mineral", "ore", "crystal", "minera", "ruda", "kryształ"],
    "nature-environment-universe-stars": ["star", "constellation", "gwiazd", "konstelacj"],
    "nature-environment-universe-planets": ["planet", "mars", "venus", "jupiter", "planet"],
    "nature-environment-universe-moon-and-sun": ["moon", "sun", "eclipse", "księżyc", "słoń", "zaćmien"],
    "nature-environment-universe-galaxies": ["galaxy", "universe", "cosmos", "galaktyk", "wszechświat", "kosmos"],
    "nature-environment-universe-space-exploration": ["rocket", "spacecraft", "astronaut", "rakieta", "astronaut", "kosmonaut"],
    # animals
    "animals-pets-dogs": ["dog", "puppy", "hound", "pies", "psa", "psi", "szczen"],
    "animals-pets-cats": ["cat", "kitten", "kot", "kotek"],
    "animals-pets-small-pets": ["hamster", "guinea pig", "rabbit", "parrot", "chomik", "królik", "papug"],
    "animals-pets-pet-care": ["leash", "collar", "kennel", "feed", "smycz", "obroż", "bud"],
    "animals-farm-cattle": ["cow", "bull", "calf", "ox", "krow", "byk", "ciel"],
    "animals-farm-pigs": ["pig", "piglet", "boar", "świ", "prosi", "dzik"],
    "animals-farm-sheep-and-goats": ["sheep", "lamb", "goat", "owc", "baran", "kozio", "koza"],
    "animals-farm-poultry-farming": ["hen", "chicken", "rooster", "cock", "kur", "kogut", "piecu"],
    "animals-farm-horses": ["horse", "pony", "stallion", "mare", "koń", "koni", "źreb"],
    "animals-wild-mammals-big-cats": ["lion", "tiger", "leopard", "lew", "tygr", "lampart"],
    "animals-wild-mammals-wolves-and-bears": ["wolf", "bear", "fox", "wil", "niedźwied", "lis"],
    "animals-wild-mammals-rodents": ["mouse", "rat", "squirrel", "beaver", "hedgehog", "mysz", "szczu", "wiewiórk", "bóbr", "jeż"],
    "animals-wild-mammals-deer-and-antelopes": ["deer", "elk", "moose", "gazelle", "sarn", "jele", "ło"],
    "animals-wild-mammals-primates": ["monkey", "ape", "gorilla", "chimpanzee", "małp", "goryl"],
    "animals-wild-mammals-marine-mammals": ["dolphin", "whale", "seal", "walrus", "delfin", "wieloryb", "fok"],
    "animals-birds-songbirds": ["sparrow", "nightingale", "lark", "wróbel", "słowik", "skowronek"],
    "animals-birds-birds-of-prey": ["eagle", "hawk", "falcon", "owl", "vulture", "orzeł", "sokół", "sow", "jastrząb"],
    "animals-birds-waterbirds": ["duck", "goose", "swan", "stork", "gull", "kaczk", "gęś", "łabędź", "bocian", "mew"],
    "animals-aquatic-freshwater-fish": ["pike", "perch", "trout", "szczupak", "okoń", "pstrąg"],
    "animals-aquatic-sea-fish": ["shark", "tuna", "cod", "herring", "eel", "rek", "tuńczyk", "węgorz"],
    "animals-aquatic-shellfish": ["crab", "lobster", "shrimp", "oyster", "snail", "krab", "homar", "krewetk", "ostryg", "ślimak"],
    "animals-insects-bees-and-wasps": ["bee", "wasp", "hornet", "honey", "pszczoł", "os"],
    "animals-insects-butterflies": ["butterfly", "moth", "caterpillar", "motyl", "gąsienic"],
    "animals-insects-beetles": ["beetle", "ladybird", "chrząszcz", "biedronk"],
    "animals-insects-flies-and-mosquitoes": ["fly", "mosquito", "gnat", "much", "komar"],
    "animals-insects-spiders": ["spider", "web", "pają", "pajęczyn"],
    "animals-insects-ants": ["ant", "mrówk"],
    "animals-reptiles-snakes": ["snake", "serpent", "viper", "cobra", "węż", "żmij", "kobr"],
    "animals-reptiles-lizards": ["lizard", "gecko", "jaszczur"],
    "animals-reptiles-turtles": ["turtle", "tortoise", "żółw"],
    "animals-reptiles-frogs": ["frog", "toad", "tadpole", "żab", "ropuch"],
    "animals-body-behaviour-fur-and-feathers": ["fur", "feather", "wool", "futro", "piór", "pierze"],
    "animals-body-behaviour-habitats": ["nest", "burrow", "habitat", "gniazdo", "nora", "siedlisk"],
    "animals-body-behaviour-feeding": ["prey", "hunt", "graze", "ofiar", "poluj", "pa"],
    "animals-body-behaviour-animal-sounds": ["bark", "meow", "moo", "roar", "howl", "crow", "hau", "miaucze", "rycze", "wyje"],
    # science-technology
    "science-technology-biology-cells-and-genetics": ["cell", "gene", "dna", "chromosome", "komórk", "gen", "chromosom"],
    "science-technology-biology-evolution": ["evolution", "species", "adapt", "ewolucj", "gatunek"],
    "science-technology-chemistry-elements": ["element", "hydrogen", "oxygen", "carbon", "iron", "gold", "silver", "pierwiastek", "wodór", "tlen", "węgiel", "żelaz", "złot", "srebr"],
    "science-technology-chemistry-compounds": ["compound", "molecule", "salt", "acid", "base", "związek", "cząsteczk", "kwas", "zasad"],
    "science-technology-chemistry-reactions": ["reaction", "react", "oxid", "reakcj", "utlen"],
    "science-technology-chemistry-laboratory": ["laboratory", "flask", "beaker", "test tube", "laborator", "kolb", "probórk"],
    "science-technology-physics-mechanics": ["force", "motion", "velocity", "friction", "sił", "ruch", "tarcie", "prędkość"],
    "science-technology-physics-electricity-and-magnetism": ["electric", "current", "voltage", "magnet", "prąd", "napięci", "magnes"],
    "science-technology-physics-optics": ["light", "lens", "mirror", "ray", "refract", "światł", "soczewk", "lustro", "promie"],
    "science-technology-physics-thermodynamics": ["heat", "energy", "entropy", "ciepl", "energi", "temperatur"],
    "science-technology-mathematics-arithmetic": ["add", "subtract", "multiply", "divide", "sum", "dodaw", "odejmo", "mnoż", "dzieli", "sum"],
    "science-technology-mathematics-geometry": ["angle", "triangle", "circle", "square", "line", "kąt", "trójkąt", "okrąg", "kwadrat", "linia"],
    "science-technology-mathematics-algebra": ["equation", "variable", "function", "równani", "zmienn", "funkcj"],
    "science-technology-mathematics-statistics": ["average", "mean", "median", "probability", "średni", "prawdopodobieństw", "statystyk"],
    "science-technology-astronomy-observation": ["telescope", "observatory", "teleskop", "obserwator"],
    "science-technology-engineering-mechanical-engineering": ["machine", "engine", "gear", "lever", "maszyn", "silnik", "koło zębate", "dźwigni"],
    "science-technology-engineering-electrical-engineering": ["circuit", "wire", "battery", "obwód", "przewód", "bateri", "akumulator"],
    "science-technology-research-experiments": ["experiment", "laboratory", "eksperymen", "doświadcz"],
    "science-technology-research-hypotheses": ["hypothesis", "theory", "hipotez", "teori"],
    "science-technology-research-measurements": ["measure", "scale", "ruler", "mierzy", "pomiar", "skal"],
    # computing-internet
    "computing-internet-hardware-computers": ["computer", "laptop", "pc", "komputer", "laptop"],
    "computing-internet-hardware-peripherals": ["keyboard", "mouse", "monitor", "printer", "scanner", "klawiatur", "myszk", "monitor", "drukow", "drukark", "skaner"],
    "computing-internet-hardware-components": ["processor", "memory", "graphics card", "motherboard", "procesor", "pamięć", "płyt główn"],
    "computing-internet-hardware-mobile-devices": ["phone", "tablet", "smartphone", "telefon", "tablet"],
    "computing-internet-hardware-storage": ["disk", "drive", "usb", "dysk", "pendrive"],
    "computing-internet-software-operating-systems": ["system", "windows", "linux", "system operacyjny"],
    "computing-internet-software-applications": ["application", "app", "program", "software", "aplikacj", "program"],
    "computing-internet-web-websites": ["website", "page", "site", "stron", "witryn"],
    "computing-internet-web-browsers": ["browser", "browse", "przeglądark"],
    "computing-internet-web-email": ["email", "mail", "inbox", "e-mail", "poczt"],
    "computing-internet-web-search": ["search", "google", "query", "wyszukiw", "szukaj"],
    "computing-internet-web-downloads": ["download", "upload", "pobiera", "wysył"],
    "computing-internet-programming-code": ["code", "coding", "script", "kod", "skrypt"],
    "computing-internet-programming-bugs-and-debugging": ["bug", "debug", "error", "błąd", "błęd"],
    "computing-internet-programming-algorithms": ["algorithm", "algorytm"],
    "computing-internet-programming-databases": ["database", "sql", "baz danych", "bazę danych"],
    "computing-internet-security-passwords": ["password", "login", "hasł", "logowani"],
    "computing-internet-security-malware": ["virus", "malware", "hacker", "haker", "antywir"],
    "computing-internet-security-privacy": ["privacy", "gdpr", "prywatnoś"],
    "computing-internet-security-backups": ["backup", "kopi zapasow"],
    "computing-internet-online-communication-chats": ["chat", "message", "czat", "wiadomoś"],
    "computing-internet-online-communication-social-media": ["social media", "facebook", "instagram", "twitter", "post", "media społecznościow"],
    "computing-internet-online-communication-video-calls": ["video call", "skype", "zoom", "rozmowa wideo"],
    # arts-culture
    "arts-culture-music-instruments": ["piano", "guitar", "violin", "drum", "flute", "trumpet", "pianino", "fortepian", "gitar", "skrzypc", "bęben", "perkusj", "flet", "trąbk"],
    "arts-culture-music-music-genres": ["jazz", "rock", "pop", "classical", "blues", "hip hop", "jazz", "rock", "blues"],
    "arts-culture-music-vocals": ["sing", "song", "choir", "voice", "śpiew", "pieś", "piosenk", "chór", "gło"],
    "arts-culture-music-concerts": ["concert", "gig", "tour", "koncert"],
    "arts-culture-music-notation": ["note", "score", "sheet music", "nuta", "nuty", "partytur"],
    "arts-culture-visual-arts-painting": ["paint", "canvas", "picture", "portrait", "landscape painting", "malow", "obraz", "portret"],
    "arts-culture-visual-arts-drawing": ["draw", "sketch", "doodle", "rysun", "rysow", "szkic"],
    "arts-culture-visual-arts-sculpture": ["sculpt", "statue", "carve", "rzeźb", "posąg", "statu"],
    "arts-culture-visual-arts-photography": ["photograph", "photo", "camera", "fotograf", "zdjęci", "aparat"],
    "arts-culture-visual-arts-exhibitions": ["exhibition", "gallery", "wystaw", "galeri"],
    "arts-culture-literature-novels": ["novel", "fiction", "powieś", "beletrystyk"],
    "arts-culture-literature-poetry": ["poem", "poet", "verse", "wiersz", "poet", "poezj"],
    "arts-culture-literature-fairy-tales": ["fairy tale", "legend", "myth", "baśń", "bajk", "legend", "mit"],
    "arts-culture-literature-reading": ["read", "reader", "library", "czyt", "bibliotek"],
    "arts-culture-film-theatre-cinema": ["film", "movie", "cinema", "kino", "filmow"],
    "arts-culture-film-theatre-acting": ["actor", "actress", "role", "aktor", "rol"],
    "arts-culture-film-theatre-theatre": ["theatre", "theater", "stage", "play", "teatr", "scen", "sztuk"],
    "arts-culture-film-theatre-animation": ["cartoon", "animation", "animate", "kreskówk", "animacj"],
    "arts-culture-architecture-monuments": ["monument", "castle", "palace", "cathedral", "pomnik", "zamek", "pałac", "katedr", "bazylik"],
    "arts-culture-architecture-architectural-styles": ["gothic", "baroque", "renaissance", "gotyck", "barok", "renesans"],
    "arts-culture-media-television": ["television", "tv", "channel", "telewiz"],
    "arts-culture-media-radio": ["radio", "broadcast", "radiow", "nadawan"],
    "arts-culture-media-press": ["newspaper", "magazine", "press", "gazet", "czasopi", "pras"],
    "arts-culture-media-journalism": ["journalist", "news", "article", "dziennikarz", "wiadomoś", "artykuł"],
    "arts-culture-events-festivals": ["festival", "fiesta", "festiwal", "jarmark"],
    "arts-culture-events-museums": ["museum", "muzej", "muzeum"],
    "arts-culture-events-awards": ["award", "prize", "oscar", "nagr"],
    # sports-games
    "sports-games-ball-sports-football": ["football", "soccer", "goal", "piłk", "nożn", "bramk"],
    "sports-games-ball-sports-basketball": ["basketball", "hoop", "dribble", "koszyk"],
    "sports-games-ball-sports-volleyball": ["volleyball", "siatków"],
    "sports-games-ball-sports-tennis": ["tennis", "racket", "racquet", "tenis", "raket"],
    "sports-games-athletics-running": ["run", "sprint", "jog", "race", "bieg", "biegn", "pobiec"],
    "sports-games-athletics-jumping": ["jump", "leap", "high jump", "skok", "skaka"],
    "sports-games-athletics-throwing": ["throw", "javelin", "shot put", "rzut", "rzuca"],
    "sports-games-water-winter-swimming": ["swim", "swimming", "pool", "pływ", "basen"],
    "sports-games-water-winter-skiing": ["ski", "nart", "narciar"],
    "sports-games-water-winter-skating": ["skate", "ice rink", "łyżw"],
    "sports-games-combat-cycling-boxing": ["box", "boxing", "punch", "bokser", "boks", "cios"],
    "sports-games-combat-cycling-martial-arts": ["karate", "judo", "taekwondo", "martial art", "karate", "judo"],
    "sports-games-combat-cycling-cycling": ["cyclist", "cycling", "kolar", "jazda na rowerze"],
    "sports-games-fitness-gym": ["gym", "barbell", "dumbbell", "siłowni", "hantl", "sztang"],
    "sports-games-fitness-yoga": ["yoga", "jog", "jogi"],
    "sports-games-fitness-workout": ["workout", "train", "exercise", "trening", "trening", "ćwicze", "ćwiczen"],
    "sports-games-board-card-chess": ["chess", "checkmate", "szach", "mat"],
    "sports-games-board-card-card-games": ["card game", "poker", "bridge", "karcian", "poker"],
    "sports-games-board-card-board-games": ["board game", "ludo", "planszówk", "gra planszow"],
    "sports-games-board-card-dice": ["dice", "roll", "kośc", "kostk"],
    "sports-games-video-games-consoles": ["console", "playstation", "xbox", "konsol"],
    "sports-games-video-games-esports": ["esport", "gamer", "e-sport", "gracz"],
    "sports-games-competitions-tournaments": ["tournament", "championship", "turniej", "mistrzostw"],
    "sports-games-competitions-teams-and-coaching": ["team", "coach", "player", "drużyn", "trener", "zawodnik"],
    "sports-games-competitions-scores": ["score", "point", "result", "wynik", "punkt"],
    "sports-games-competitions-olympics": ["olympic", "olimpijsk", "olimpiad"],
    # emotions-personality
    "emotions-personality-positive-joy": ["joy", "happy", "happiness", "glad", "delight", "rado", "ciesz", "wesol", "zadowol"],
    "emotions-personality-positive-hope": ["hope", "hopeful", "nadziej"],
    "emotions-personality-positive-pride": ["proud", "pride", "dum", "zadowolony z siebie"],
    "emotions-personality-negative-anger": ["angry", "anger", "furious", "rage", "mad", "złos", "gniew", "wściekł", "zły"],
    "emotions-personality-negative-fear": ["fear", "afraid", "scared", "fright", "terror", "strach", "lęk", "bać"],
    "emotions-personality-negative-sadness": ["sad", "sadness", "sorrow", "grief", "smute", "smutn", "żałob", "rozpacz"],
    "emotions-personality-negative-disgust": ["disgust", "nasty", "obrzyd", "wstręt"],
    "emotions-personality-negative-envy": ["envy", "envious", "zawiś", "zazdroś"],
    "emotions-personality-negative-shame": ["ashamed", "shame", "wstyd"],
    "emotions-personality-complex-jealousy": ["jealous", "jealousy", "zazdro"],
    "emotions-personality-complex-embarrassment": ["embarrassed", "awkward", "krępowa", "zażenowan"],
    "emotions-personality-complex-guilt": ["guilty", "guilt", "win", "winny"],
    "emotions-personality-complex-loneliness": ["lonely", "loneliness", "samotn"],
    "emotions-personality-states-stress": ["stress", "stressed", "stres", "nerw"],
    "emotions-personality-states-calm": ["calm", "peaceful", "quiet", "spokój", "spokojn", "cichy"],
    "emotions-personality-states-boredom": ["bored", "boring", "nud", "nudny"],
    "emotions-personality-states-excitement": ["excited", "excitement", "thrilled", "podekscytowan", "ekscyt"],
    "emotions-personality-states-concentration": ["concentrate", "focus", "attention", "koncentrow", "skupien", "uwag"],
    "emotions-personality-attitudes-optimism": ["optimist", "optymist"],
    "emotions-personality-attitudes-pessimism": ["pessimist", "pesymist"],
    "emotions-personality-attitudes-patience": ["patient", "patience", "cierpliw"],
    "emotions-personality-attitudes-ambition": ["ambitious", "ambition", "ambicj"],
    "emotions-personality-coping-comfort": ["comfort", "console", "pocies", "krzepi"],
    "emotions-personality-coping-encouragement": ["encourage", "zachęc"],
    "emotions-personality-coping-complaining": ["complain", "whine", "narzek", "marud"],
    "emotions-personality-coping-forgiveness": ["forgive", "wybacz", "przebacz"],
    # communication-language
    "communication-language-speech-acts-greetings": ["hello", "hi", "greet", "welcome", "witaj", "cześć", "dzień dobry", "pozdrow"],
    "communication-language-speech-acts-apologies": ["sorry", "apologize", "apologise", "przeprasz", "przykro"],
    "communication-language-speech-acts-requests": ["please", "request", "ask", "prosz", "prośb", "prosi"],
    "communication-language-speech-acts-invitations": ["invite", "invitation", "zapras", "zaproszen"],
    "communication-language-speech-acts-thanks": ["thank", "thanks", "grateful", "dzięk", "wdzięcz"],
    "communication-language-speech-acts-farewells": ["goodbye", "bye", "farewell", "do widzenia", "żegnaj", "pożegn"],
    "communication-language-speech-acts-compliments": ["compliment", "flatter", "komplement"],
    "communication-language-conversation-discussions": ["discuss", "debate", "dyskutow", "dyskusj", "debat"],
    "communication-language-conversation-agreement-and-disagreement": ["agree", "disagree", "zgadz", "niezgadz"],
    "communication-language-structure-words-and-meaning": ["word", "meaning", "słów", "słow", "znaczen"],
    "communication-language-structure-sounds-and-letters": ["letter", "alphabet", "sound", "liter", "alfabet", "głosk"],
    "communication-language-structure-punctuation": ["comma", "full stop", "period", "przecin", "kropk"],
    "communication-language-writing-letters": ["write", "letter", "pisa", "list"],
    "communication-language-writing-essays": ["essay", "composition", "esej", "wypracowani"],
    "communication-language-writing-notes-and-messages": ["note", "message", "memo", "notatk", "wiadomoś"],
    "communication-language-writing-emails": ["email", "e-mail", "mail"],
    "communication-language-media-comm-telephone": ["call", "phone", "ring up", "dzwoni", "rozmowa telefoniczn"],
    "communication-language-media-comm-postal": ["post", "mail", "stamp", "envelope", "poczt", "znaczek", "kopert"],
    "communication-language-media-comm-translation": ["translate", "translation", "tłumacz", "przekład"],
    "communication-language-rhetoric-persuasion": ["persuade", "convince", "przekon", "perswazj"],
    "communication-language-rhetoric-jokes": ["joke", "funny", "żart", "śmiesz"],
    "communication-language-rhetoric-sarcasm": ["sarcasm", "sarcastic", "irony", "sarkast", "ironi"],
    # time-numbers
    "time-numbers-clock-hours-and-minutes": ["hour", "minute", "second", "clock", "o'clock", "godzin", "minut", "sekund", "zegar"],
    "time-numbers-clock-early-and-late": ["early", "late", "wcześ", "późn"],
    "time-numbers-clock-schedules": ["schedule", "timetable", "agenda", "harmonogram", "grafik"],
    "time-numbers-days-months-weekdays": ["monday", "tuesday", "wednesday", "thursday", "friday", "weekday", "poniedziałek", "wtorek", "środ", "czwartek", "piątek"],
    "time-numbers-days-months-weekends": ["weekend", "saturday", "sunday", "sobota", "niedziela", "weekend"],
    "time-numbers-days-months-months": ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "month", "styczeń", "luty", "kwiecień", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "grudzień", "miesiąc"],
    "time-numbers-calendar-anniversaries": ["anniversary", "rocznic"],
    "time-numbers-calendar-deadlines": ["deadline", "termin"],
    "time-numbers-quantity-counting": ["count", "number", "licz", "liczba", "numer"],
    "time-numbers-quantity-large-numbers": ["thousand", "million", "billion", "tysiąc", "milion", "miliard"],
    "time-numbers-quantity-fractions": ["half", "quarter", "third", "fraction", "połow", "ćwier", "ułamek"],
    "time-numbers-quantity-percentages": ["percent", "percentage", "procent"],
    "time-numbers-measurement-length": ["metre", "meter", "centimetre", "kilometre", "inch", "foot", "yard", "length", "dług", "dlugoś"],
    "time-numbers-measurement-weight": ["kilogram", "gram", "pound", "ton", "weight", "kilogram", "gram", "wag", "cięż"],
    "time-numbers-measurement-volume": ["litre", "liter", "gallon", "volume", "litr", "galon", "objętoś"],
    "time-numbers-measurement-temperature": ["degree", "celsius", "fahrenheit", "stopni", "temperatur"],
    "time-numbers-measurement-area": ["square metre", "hectare", "acre", "powierzchn", "hektar"],
    "time-numbers-age-duration-age": ["age", "years old", "wiek", "lat"],
    "time-numbers-age-duration-duration": ["during", "last", "while", "trwa", "czas trwania"],
    "time-numbers-age-duration-frequency": ["often", "always", "never", "sometimes", "usually", "częst", "zawsz", "nigdy", "czasami", "zazwyczaj"],
    "time-numbers-age-duration-past-and-future": ["past", "future", "ago", "soon", "przeszł", "przyszł", "wkrótce", "temu"],
    # law-politics
    "law-politics-legal-system-courts": ["court", "tribunal", "sąd", "trybunał"],
    "law-politics-legal-system-judges-and-juries": ["judge", "jury", "sędzi"],
    "law-politics-legal-system-lawyers": ["lawyer", "advocate", "counsel", "adwokat", "mecenas", "radc"],
    "law-politics-legal-system-trials": ["trial", "hearing", "case", "proces", "rozpraw"],
    "law-politics-legal-system-evidence": ["evidence", "witness", "proof", "dowód", "dowod", "świad"],
    "law-politics-crime-crimes": ["crime", "criminal", "offence", "offense", "przestęp", "przestępc"],
    "law-politics-crime-theft-and-robbery": ["steal", "theft", "rob", "robbery", "burglar", "thief", "krad", "kraść", "złodziej", "rabun"],
    "law-politics-crime-fraud": ["fraud", "swindle", "cheat", "oszust", "oszukiw"],
    "law-politics-crime-penalties": ["fine", "penalty", "punishment", "kara", "grzywn"],
    "law-politics-crime-prison": ["prison", "jail", "imprison", "więzi", "więzie", "więzienny", "wiezion"],
    "law-politics-government-parliaments": ["parliament", "sejm", "congress", "parlament"],
    "law-politics-government-presidents-and-prime-ministers": ["president", "prime minister", "premier", "prezydent"],
    "law-politics-government-elections": ["election", "vote", "ballot", "wybor", "głosow"],
    "law-politics-government-constitutions": ["constitution", "konstytucj"],
    "law-politics-government-ministries": ["minister", "ministry", "ministr"],
    "law-politics-policy-regulations": ["regulation", "rule", "law", "przepis", "prawo", "ustaw"],
    "law-politics-citizenship-rights": ["right", "freedom", "liberty", "praw", "wolnoś", "swobod"],
    "law-politics-citizenship-duties": ["duty", "obligation", "obowiązek", "obowiązk"],
    "law-politics-citizenship-identity-documents": ["identity card", "id", "document", "dowód osobisty", "dowó"],
    "law-politics-international-treaties": ["treaty", "pact", "traktat", "pakt"],
    "law-politics-international-diplomacy": ["diplomat", "embassy", "ambassador", "dyplomat", "ambasad", " Ambasada".strip()],
    "law-politics-international-war-and-peace": ["war", "peace", "army", "battle", "wojn", "pokój", "wojsk", "armi", "bitw"],
    "law-politics-international-organizations": ["united nations", "nato", "eu", "organization", "organizacj"],
    # industry-crafts
    "industry-crafts-manufacturing-factories": ["factory", "plant", "works", "fabryk", "zakład"],
    "industry-crafts-manufacturing-machinery": ["machine", "machinery", "lathe", "maszyn"],
    "industry-crafts-manufacturing-assembly": ["assemble", "assembly", "montaż", "składa"],
    "industry-crafts-manufacturing-quality-control": ["quality", "inspection", "jakoś", "kontrol"],
    "industry-crafts-materials-metals": ["steel", "copper", "aluminium", "aluminum", "brass", "stalow", "stal", "miedź", "miedzian", "aluminiow"],
    "industry-crafts-materials-plastics": ["plastic", "vinyl", "tworzyw", "plastik"],
    "industry-crafts-materials-textiles": ["textile", "cloth", "weave", "tkanin", "tkactw", "tka"],
    "industry-crafts-materials-glass-and-ceramics": ["glass", "ceramic", "porcelain", "szkl", "cerami", "porcelan"],
    "industry-crafts-construction-building-sites": ["construction site", "scaffold", "crane", "budow", "rusztowan", "dźwig"],
    "industry-crafts-construction-masonry": ["brick", "mortar", "cement", "cegieł", "mur", "cement"],
    "industry-crafts-construction-plumbing": ["pipe", "plumb", "tap", "faucet", "rur", "hydraulik", "kran"],
    "industry-crafts-construction-carpentry": ["carpent", "joinery", "timber", "stolar", "stolark", "tesarsk"],
    "industry-crafts-agriculture-crop-farming": ["sow", "plough", "plow", "irrigate", "sia", "ory", "podlew"],
    "industry-crafts-agriculture-fisheries": ["fish", "fisherman", "angler", "rybak", "łow", "wędk"],
    "industry-crafts-agriculture-forestry": ["forest", "lumberjack", "logger", "leśnic", "leśn"],
    "industry-crafts-energy-electricity-production": ["power plant", "turbine", "generator", "elektrowni", "turbina", "prądnica"],
    "industry-crafts-energy-oil-and-gas": ["oil", "petroleum", "gas", "naft", "rop", "gazown"],
    "industry-crafts-energy-nuclear-energy": ["nuclear", "reactor", "atomow", "reaktor"],
    "industry-crafts-logistics-logistics": ["logistics", "supply chain", "logistyk"],
    "industry-crafts-logistics-shipping-cargo": ["cargo", "freight", "shipment", "ładunek", "fracht", "przesyłk"],
    "industry-crafts-logistics-warehousing": ["warehouse", "depot", "magazyn"],
    "industry-crafts-logistics-delivery": ["deliver", "courier", "dostaw", "dostarcz", "kurier"],
    "industry-crafts-crafts-services-pottery": ["pottery", "ceramicist", "garncar", "garncarsk"],
    "industry-crafts-crafts-services-jewelry-making": ["jeweller", "goldsmith", "jubiler", "złotnik"],
    "industry-crafts-crafts-services-repairs": ["repair", "fix", "mend", "napraw", "remon"],
    # general
    "general-core-general": ["thing", "stuff", "item", "rzecz", "rzecz"],
    "general-core-abstract-ideas": ["idea", "thought", "concept", "mind", "pomysł", "myśl", "pojęci", "umysł"],
    "general-core-actions-general": ["do", "make", "act", "action", "robi", "czyn", "działan"],
    "general-core-descriptions-general": ["good", "bad", "nice", "big", "small", "dobr", "zł", "ładn", "duż", "mał"],
}

# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def leaf_to_keywords(slug: str) -> List[str]:
    """Explicit patterns for a leaf, or auto-derived patterns from its name."""
    explicit = LEAF_KEYWORDS.get(slug)
    if explicit:
        return explicit
    node = NODES_BY_SLUG.get(slug)
    if not node:
        return []
    name = node["nameEn"].lower()
    auto: List[str] = []
    for token in re.split(r"[^a-z]+", name):
        if len(token) >= 4 and token not in {"and", "the", "for", "with", "other", "general"}:
            auto.append(token)
    return auto


def build_pattern_index() -> List[Tuple[re.Pattern, str]]:
    """[(compiled_pattern, leaf_slug)] sorted by pattern length desc (longer,
    more specific patterns win first)."""
    entries: List[Tuple[re.Pattern, str]] = []
    for slug in LEAF_SLUGS:
        for kw in leaf_to_keywords(slug):
            entries.append((re.compile(r"(?i)\b" + re.escape(kw)), slug))
    entries.sort(key=lambda e: -len(e[0].pattern))
    return entries


if __name__ == "__main__":  # pragma: no cover - manual check
    print(f"domains={sum(1 for n in NODES if n['level'] == 1)}")
    print(f"subcategories={sum(1 for n in NODES if n['level'] == 2)}")
    print(f"leaves={len(LEAF_SLUGS)}")
    print(f"explicit keyword leaves={len(LEAF_KEYWORDS)}")
    dupes = [s for s in NODES_BY_SLUG if list(NODES_BY_SLUG).count(s) != 1]
    print(f"duplicate slugs: {dupes or 'none'}")

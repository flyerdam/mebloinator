# Mebloinator – plan

Planer pomieszczeń w przeglądarce, którego główną przewagą są **łatwe szafki na wymiar** (i inne meble).
Rzut 2D z pełnymi wiązaniami CAD, podgląd 3D, materiały z teksturami, kreator dla laika.
Na start: **kuchnia**.

Aplikacja: https://flyerdam.github.io/mebloinator/

## Założenia

- Interfejs po polsku, wymiary w milimetrach.
- Dwa poziomy trudności: **tryb prosty** (kreator, dwuklik na ścianie → wpisz długość) i **tryb CAD** (pełne wiązania: pozioma, pionowa, równoległość, prostopadłość, równe długości, współliniowość, symetria, wymiary sterujące / informacyjne).
- Rysuje się **wewnętrzny obrys** pomieszczenia (tak jak mierzy się miarką); grubość ścian zewnętrznych dokłada się na zewnątrz.
- Meble są **parametryczne**: kilka liczb + lista sekcji frontu → prawdziwe płyty (korpus, plecy, półki, fronty, cokół, blat).
- Szafki przyklejają się do ścian i podążają za nimi, gdy zmienia się kształt pokoju.
- Projekt zapisuje się automatycznie w przeglądarce; plik `.mebloinator.json` to kopia / wymiana.

## Etapy

| # | Etap | Stan |
|---|------|------|
| 0 | Solver wiązań (planegcs, wasm) i model szkicu | ✅ |
| 1 | Szkielet: rzut 2D, ściany, widok 3D, zapis projektu | ✅ |
| 2 | Pełny CAD: wszystkie wiązania, wymiary, DOF, konflikty, cofanie | ✅ |
| 3 | Kreator pomieszczenia, tryb prosty, ścianki działowe, drzwi i okna | ✅ |
| 4 | Szafki parametryczne: dolne, górne, słupki, sekcje frontu, przyklejanie do ścian | ✅ |
| 5 | Materiały i tekstury (fronty, blat, korpusy, cokół, uchwyty), szafki narożne L i skośne | ✅ |
| 5b | Zakładki Pomieszczenie / Meble, macierz wiązań z podpowiedziami, płyty grzewcze, zlewozmywaki, AGD wolnostojące (lodówki, kuchenki), własne kolory, więcej dekorów drewna | ✅ |
| 5c | Szafki pod zmywarkę 45 i 60 cm, okapy (kominowy, wyspowy, podszafkowy), ścianki i panele z lamel, zwijane grupy w bibliotece | ✅ |
| 5d | Salon: szafki RTV i witryny (wolnostojące, nóżki / cokół / wiszące, fronty obok siebie, szkło), kanapy i narożniki, fotel, stoliki kawowe, drapaki dla kota (w tym ekstremalny do sufitu), ekspresy do kawy; lamele obracane w poprzek ściany | ✅ |
| 5e | Telewizory (na ścianie, na stopie, na nóżkach; przekątna w calach), łóżka (tapicerowane, drewniane, niskie; rozmiar materaca), biurka (stelaż, kontenerek, klasyczne, do pracy na stojąco), mikrofale (wolnostojące i do zabudowy w słupku / szafce górnej), stoliki owalne i okrągłe, szkło jako blat; sprzęt stawiany na meblu pod spodem; nowe tekstury drewna; interfejs na tablety i telefony | ✅ |
| 6 | Inne meble (szafy, regały, komody, stoły, krzesła, łóżka) i biblioteka szablonów (zapisywanie własnych szafek / zestawów) | ⏳ następny |
| 7 | Widok ściany (rozwinięcie / elewacja), lista formatek do cięcia, eksport (PDF, CSV, obraz) | ⏳ |

## Co jest zrobione (skrót)

- **Pomieszczenie:** ściany zewnętrzne i działowe (grubość i strona grubości), drzwi i okna przeciągane wzdłuż ściany, kreator (prostokąt, L, U, dowolny), przykłady.
- **CAD:** wiązania geometryczne i wymiarowe, liczba stopni swobody, wykrywanie przewiązania, wymiary sterujące / informacyjne, linie pomocnicze, łączenie punktów, blokada współrzędnych.
- **Szafki:** dolne / górne / słupki; sekcje: drzwi (1–2 skrzydła, zawiasy L/P), szuflady, klapy, półki otwarte, piekarnik; narożne L i skośne (strona narożnika dobierana automatycznie); przyciąganie do sąsiadów, ościeży i końców ścian; wymiary odstępów do wpisania na rzucie.
- **Blat:** płyta grzewcza (indukcyjna, ceramiczna, gazowa; 30–90 cm), zlewozmywak (1 komora, z ociekaczem, 1,5, 2 komory; stal / granit) z baterią i wycięciem w blacie.
- **Zmywarka do zabudowy:** szafki 45 cm (urządzenie 448 mm) i 60 cm (598 mm), wnęka 815–875 mm pod blatem, min. 550 mm głębokości – bez korpusu, z frontem w dekorze kuchni; ostrzeżenia, gdy wymiary nie pasują.
- **Okapy:** kominowy (komin przy ścianie), wyspowy (komin na środku), podszafkowy (z wysuwem); domyślnie 65 cm nad blatem, przycisk „komin do sufitu”.
- **Lamele:** ścianka działowa z lamel (wolnostojąca), z ramą, panel ścienny z płytą z tyłu; szerokość lameli, odstęp (wyrównywany, żeby po obu stronach była lamela), dekor. Ustawiona w poprzek ściany zachowuje kierunek i dosuwa się końcem do lica ściany (R obraca też ściankę przyklejoną do ściany).
- **Salon:** szafki wolnostojące (RTV wisząca, na nóżkach, z wnęką; witryny wysoka, wąska, komoda z witryną) – na nóżkach / cokole / wiszące, korpus w jednym dekorze, sekcje z kilkoma frontami obok siebie (z przegrodami), drzwi i klapy ze szkłem w ramce.
- **Wypoczynek:** sofy (nowoczesna, klasyczna), narożniki L (róg po lewej / prawej, długość obu ramion), fotel; stoliki kawowe (prostokątny z półką, okrągły na kolumnie, owalny / okrągły na nóżkach, zestaw dwóch; blat także ze szkła bezbarwnego, dymionego lub satynowego); tkaniny, welury, bouclé, skóra.
- **Drapaki:** mały, wieża z domkiem, ekstremalny od podłogi do sufitu (słupki z sizalu, półki, domki, hamaki, kładka, legowiska, zabawki); układ dopasowuje się do wymiarów.
- **Ekspresy do kawy:** automatyczny, kolbowy (1 lub 2 grupy – kawiarniany), kapsułkowy, przelewowy z dzbankiem; stoją na blacie.
- **RTV, sypialnia, biuro:** telewizory 32–85″ (na ścianie z uchwytem, na stopie, na nóżkach), łóżka z materacem, kołdrą i poduszkami (rozmiar materaca 90–200 × 200–220), biurka 4 rodzajów. Telewizor na stopie, mikrofala i ekspres przesunięte na szafkę, stolik, biurko albo lodówkę same stają na jej blacie.
- **Mikrofale:** wolnostojące na blat (z wyświetlaczem / z pokrętłami) i sekcja „Mikrofala” w słupku i szafce górnej (czarny front z oknem i panelem, bez uchwytu).
- **Interfejs mobilny:** na tabletach (≤1100 px) narzędzia / biblioteka i właściwości wysuwają się z boków, menu pliku pod „⋯”; na telefonach (≤700 px) właściwości w dolnym panelu, który otwiera się po stuknięciu mebla lub ściany; dotyk: stuknięcie wstawia, jeden palec przesuwa widok, dwa palce przybliżają; większe przyciski i podpisy narzędzi na ekranach dotykowych.
- **AGD wolnostojące:** lodówki (zamrażarka dół / góra / brak / side by side, zawiasy) i kuchenki (gaz / indukcja / ceramika, wysokość równo z blatem), wykończenie z katalogu lub dowolny kolor.
- **Materiały:** ~50 dekorów (kolory, 14 gatunków drewna, marmury, granit, konglomerat, beton, metale, tkaniny, len, szkło), proceduralne tekstury w skali 1:1, kierunek słojów; drewno jak fornir: pasy, słoje co kilka mm, „katedry”, pory, niski kontrast; własny kolor z palety (mat / połysk); front indywidualny dla szafki; fronty bezuchwytowe.

## Znane ograniczenia / dług

- Blaty są osobne dla każdej szafki (brak ciągłego blatu i łączenia słojów).
- Płyta grzewcza leży na blacie (bez wycięcia); zlew ma wycięcie.
- Brak ostrzeżeń o kolizjach mebli.
- Narożne szafki bez szuflad / karuzeli.
- Tekstury proceduralne, nie zdjęciowe.
- Paczka 3D ~1 MB (three.js), ładowana leniwie.

## Następny krok – etap 6

1. Model „mebla ogólnego” (korpus + podziały pionowe/poziome + fronty) – wspólny z szafkami kuchennymi.
2. Szafa (drzwi uchylne / przesuwne, drążek, półki), regał, komoda, szafka RTV.
3. Meble gotowe (bryły): stół, krzesła (łóżka, sofy, biurka i stoliki już są).
4. Biblioteka szablonów: zapisz zaznaczony mebel / zestaw jako własny szablon (localStorage + w pliku projektu).
5. Ostrzeżenia o kolizjach (mebel–mebel, mebel–drzwi/okno).

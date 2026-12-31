# WANAS Community dla Home Assistant

**Wersja 4.4.1** · Home Assistant od 2024.12 · Modbus · [Panele](#panele) · [Instalacja](#instalacja)

Sprawdź, jaka temperatura trafia do domu, ile ciepła odzyskuje centrala i jak pracuje nawilżacz. Integracja łączy się lokalnie z rekuperatorem WANAS przez bramkę Modbus. Z poziomu Home Assistant możesz zmieniać biegi wentylatorów, obsługiwać wyposażenie centrali i edytować harmonogram tygodniowy.

| Widok | Co zobaczysz |
| --- | --- |
| **Wentylacja** | Schemat przepływu powietrza, temperatury, wydajność nawiewu i wywiewu, aktywny program i czas do wymiany filtra |
| **Nawilżacz COMBO** | Temperatury przed i za matą, wilgotność względem nastaw, szacowany stan maty, odparowanie i czas zapotrzebowania |
| **Odzysk ciepła** | Porównanie sprawności temperaturowej i mocy cieplnej po stronie nawiewu i wyciągu |
| **Energia i koszty** | Energia odzyskana, zużycie prądu z zewnętrznego licznika, koszty zmienne G12w i czas objęty pomiarami |
| **Diagnostyka** | Skuteczność odczytów Modbus, czas odpowiedzi, ponowienia i błędy z ostatnich 24 godzin |

Zakres funkcji zależy od modelu, wersji sterownika i wyposażenia. Integracja używa domeny `wanas_community`.

## Instalacja

1. W Marketplace (HACS) otwórz **Niestandardowe repozytoria**. Dodaj `https://github.com/geogarden/hassio-integration-wanas` w kategorii **Integracja**.
2. Pobierz **Wanas (Community)** i uruchom ponownie Home Assistant.
3. Otwórz **Ustawienia → Urządzenia i usługi → Dodaj integrację**. Wyszukaj **Wanas (Community)**.
4. Podaj adres IP bramki i parametry połączenia. Zaznacz tylko zamontowane moduły, w tym nawilżacz i panele maxiCONTROL, jeśli je masz.
5. Po połączeniu porównaj temperatury oraz przepływy z panelem centrali.

Przy instalacji ręcznej skopiuj katalog [wanas_community](https://github.com/geogarden/hassio-integration-wanas/tree/main/custom_components/wanas_community) do `/config/custom_components/` i zrestartuj Home Assistant.

### Połączenie z centralą

| Parametr | Wartość domyślna | Jak dobrać |
| --- | --- | --- |
| Protokół | `rtu_over_tcp` | Dla przezroczystej bramki RS485. Dostępne są również `tcp` i `udp` |
| Port | `502` | Ustaw port nasłuchu bramki |
| Adres urządzenia | `1` | Dopasuj do adresu Modbus sterownika |

W opcjach integracji możesz zmienić odstęp odczytów w zakresie 5–600 sekund. Przy innej mapie rejestrów użyj konfiguracji zaawansowanej. Przezroczystą bramkę RS485 powinien odpytywać jeden klient Modbus.

## Panele

Integracja rejestruje własne karty. Po instalacji odśwież przeglądarkę, wybierz **Edytuj pulpit → Dodaj kartę** i wyszukaj WANAS.

| Gotowy widok YAML | Zawartość |
| --- | --- |
| [WANAS Granat](https://github.com/geogarden/hassio-integration-wanas/blob/main/Wanas-Granat.yaml) | Wentylacja, odzysk ciepła, energia i diagnostyka |
| [Nawilżacz COMBO 4.4.1](https://github.com/geogarden/hassio-integration-wanas/blob/main/WANAS-Nawilzacz-4.4.1.yaml) | Mata, wykresy temperatur, odparowanie, wilgotność pomieszczeń i pobór mocy |

Gotowe widoki wklej do edytora YAML **nowego widoku**. Dopasuj identyfikatory encji do swojej instalacji. Przykłady korzystają z dodatków Mushroom, mini-graph-card i card-mod. Jeśli nie używasz motywu Selfa Granat, usuń wiersz `theme: Selfa Granat`. Wykresy dobowe wymagają statystyk Recorder.

### Pojedyncze karty

Do edytora ręcznej konfiguracji karty wklej jeden z poniższych przykładów.

**Przegląd centrali**

```yaml
type: custom:wanas-card
```

**Nawilżacz bez powtarzania schematu domu**

```yaml
type: custom:wanas-card
initial_tab: evap
show_diagram: false
show_modules: false
show_now: false
show_timed: false
show_clock: false
```

**Harmonogram tygodniowy**

```yaml
type: custom:wanas-schedule-card
```

## Jak skonfigurować COMBO

Najpierw sprawdź położenie sond. Opcję **COMBO – EXTRA TEMP na nawiewie za nawilżaczem** włącz tylko wtedy, gdy dodatkowa sonda rzeczywiście mierzy temperaturę powietrza za matą.

| Punkt pomiarowy w takim układzie | Rejestr | Zastosowanie |
| --- | --- | --- |
| Przed matą | WANAS R6 | Ocena odzysku ciepła przed chłodzeniem ewaporacyjnym |
| Za matą | EXTRA TEMP R29 | Temperatura nawiewu do domu |
| R6 minus R29 | Różnica temperatur | Szacowanie efektu chłodzenia na odcinku maty |

Źródło temperatury do obliczeń odzysku wybierasz osobno. Możesz wskazać R6, R29 lub zewnętrzną encję temperatury w °C. Jeśli chcesz ocenić sam wymiennik w opisanym układzie, wybierz **WANAS (6)**. Zmiana źródła zachowuje dotychczasowe liczniki.

Niższa temperatura za mokrą matą może wynikać z parowania. Spadek mocy cieplnej powietrza na tym odcinku nie określa całkowitej straty energii. Wartości przed i za matą dotyczą tego samego strumienia powietrza, więc nie należy ich sumować.

## Jak czytać dane nawilżacza

W opcjach modelu wpisz progi wilgotności, liczbę czujników łazienkowych i czasy otwarcia oraz zamknięcia zaworu zgodnie z panelem WANAS. Rozróżnij trzy liczniki.

| Licznik | Co oznacza |
| --- | --- |
| **Funkcja ON** | Czas, przez który integracja widziała włączoną funkcję nawilżania |
| **Zapotrzebowanie** | Czas, w którym według modelu wilgotność i nastawy uzasadniały nawilżanie |
| **Otwarcie zaworu ≈** | Szacowany udział czasu otwarcia w okresie zapotrzebowania |

Przykładowo przy otwarciu przez 45 s i przerwie 300 s udział otwarcia wynosi 45 / 345, czyli około 13%. Przez godzinę zapotrzebowania daje to około 7 min 50 s. To wyliczenie nie potwierdza fizycznego ruchu zaworu.

Po osiągnięciu zadanej wilgotności karta może równocześnie pokazywać gotowość i możliwe wysychanie. Woda pozostająca w macie może nadal parować.

| Encja domyślna | Znaczenie |
| --- | --- |
| `sensor.wanas_evap_mat` | Szacowany stan maty i atrybuty modelu |
| `sensor.wanas_evap_power` | Moc chłodzenia powietrza w W |
| `sensor.wanas_evap_rate` | Tempo odparowania w l/h |
| `sensor.wanas_evap_day` | Szacowana ilość wody odparowanej dzisiaj |
| `sensor.wanas_evap_demand_day` | Dzisiejszy czas zapotrzebowania |
| `sensor.wanas_evap_valve_day` | Szacowany czas otwarcia zaworu dzisiaj |

Model wykorzystuje przepływ nawiewu, różnicę temperatur i przelicznik 680 Wh/l. **Odparowanie nie określa poboru wody z instalacji.** Woda odprowadzona do odpływu i zużyta przy płukaniu nie jest mierzona tym sposobem. Informacja o możliwej pracy nagrzewnicy również wymaga potwierdzenia osobnym pomiarem.

## Energia i koszty G12w

Wybierz encję mocy centrali w W lub kW i licznik energii w Wh lub kWh, np. Smart Rail. Przy pompie ciepła wskaż czujnik binarny jej rzeczywistej pracy. Stan ON wstrzymuje obliczenia odzysku.

Wpisz własne stawki zmienne brutto w zł/kWh. Model G12w przyjmuje tańsze godziny 22–6 i 13–15 oraz weekendy i święta. Sprawdź zgodność z taryfą. Wynik pomija opłaty stałe i bilansowanie fotowoltaiki.

Stosunek odzysku do poboru obejmuje czas, dla którego dostępne były oba pomiary. Przy porównywaniu liczników sprawdź atrybuty `heat_hours`, `electric_hours` i `matched_hours`. Okresy z brakującymi próbkami i przerwy dłuższe niż 10 minut mogą zmniejszyć pokrycie.

## Harmonogram i zegar

Karta harmonogramu umożliwia edycję pięciu przedziałów każdego dnia tygodnia. Akcja `wanas_community.get_schedule` odczytuje program, a `wanas_community.set_schedule` zapisuje całe wybrane dni w sterowniku. Przed zapisem odczytaj aktualny program.

```yaml
action: wanas_community.get_schedule
data:
  refresh: true
response_variable: week
```

Zegar można ustawić ręcznie przyciskiem synchronizacji. Opcjonalna automatyczna synchronizacja jest domyślnie wyłączona. Po włączeniu co pięć minut sprawdza czas i koryguje odchylenie większe niż minuta.

## Diagnostyka

- **Brak połączenia** — sprawdź adres, port, protokół, parametry RS485 i obecność drugiego klienta. Porównaj liczbę błędów z liczbą ponowień i odzyskanych odczytów.
- **Brak encji modułu** — sprawdź wyposażenie zaznaczone w opcjach integracji. Sterownik może odpowiadać na rejestry również bez zamontowanego modułu.
- **Brak wykresu** — sprawdź historię encji w Recorder i dostępność statystyk. Brak danych nie oznacza zerowego zużycia.
- **Nieoczekiwana temperatura nawiewu** — porównaj lokalizację sond, adres, surową wartość i skalę w atrybutach czujnika. Integracja nie zapisuje korekt temperatur do sterownika.

[Zgłoś problem](https://github.com/geogarden/hassio-integration-wanas/issues) · [Wydania](https://github.com/geogarden/hassio-integration-wanas/releases) · [Licencja MIT](https://github.com/geogarden/hassio-integration-wanas/blob/main/LICENSE)

Projekt społecznościowy oparty na pracy **JI ENGINEERING**.

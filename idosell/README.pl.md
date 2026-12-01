# Jak dodać czat Convor do IdoSell

[English instructions](./README.md)

Użyj **Dodatków HTML/JS** w IdoSell, żeby wgrać plik przygotowany dla Twojego
sklepu. Plik wczytuje czat z `https://cdn.convor.io/widget.js` i przekazuje
publiczny klucz widgetu Twojej witryny. Nie jest to wtyczka ZIP ani aplikacja
IdoSell Apps. Dodatek nie wymaga klucza API IdoSell i nie synchronizuje
produktów ani zamówień.

## Przygotuj plik HTML

1. W Convor otwórz **Witryny** i wybierz witrynę sklepu. Przejdź do
   **Widget i domeny → Otwórz instalację → Instalacja i bezpieczeństwo**.
   W sekcji **Kod do osadzenia** skopiuj cały skrypt.
2. Wklej go do [generatora pliku dla IdoSell](https://convor.io/pl/integrations/idosell#idosell-upload-file)
   i wpisz dokładną domenę sklepu. Przeglądarka utworzy
   `convor-idosell-addon.html` bez wysyłania kodu do Convor.

Plik możesz też przygotować w terminalu. Wystarczy Node.js 20 lub nowszy;
nie musisz instalować żadnych pakietów. Podaj `data-key` ze swojego kodu
do osadzenia. Jeśli kod zawiera `data-convor-verification`, przekaż również
wartość tego atrybutu w opcji `--verification`.
Plik z terminala wczytuje czat po otwarciu strony. Jeśli zbierasz zgodę
na czat przez zaawansowany baner cookies IdoSell, wybierz kategorię
przypisaną do czatu w generatorze w przeglądarce.

```bash
node idosell/build-addon.cjs --widget-key "$PUBLIC_WIDGET_KEY" \
  --hostname "$STOREFRONT_HOSTNAME"
```

Polecenie sprawdza format klucza i nie nadpisuje istniejących plików.
Nie podawaj hasła administratora ani prywatnego klucza API zamiast `data-key`.

## Ogranicz dodatek do jednego adresu sklepu

Podaj samą nazwę hosta, bez `https://`, ścieżki ani znaku wieloznacznego.
Przeglądarka pobierze `widget.js` tylko wtedy, gdy adres strony ma dokładnie
tę nazwę hosta. Wariant z `www` ani inna subdomena nie pasują. Warunek
dotyczy tylko dodatku Convor. Nie musisz zmieniać ustawień współdzielenia,
które go nie dotyczą.

W Convor otwórz **Widget i domeny → Dozwolone domeny**. Dodaj nazwy hostów
sklepu bez symboli wieloznacznych i sprawdź, czy każda pozycja jest oznaczona
jako **Dokładna nazwa hosta**. W polu **Polityka domen** wybierz **Tylko
wskazane domeny** i zapisz zmiany. Convor niezależnie sprawdza tę listę na
serwerze. Może odmówić uruchomienia widgetu, ale nie zatrzyma pobierania
`widget.js`. To pobranie blokuje warunek w pliku HTML.

## Wgraj plik do IdoSell

1. W panelu IdoSell otwórz **Sklep → Dodatki HTML/JS**. Utwórz lub wybierz
   kampanię dla czatu Convor, ustaw **Aktywna: tak** i zaznacz właściwy sklep
   w polu **Strony**.
2. Kliknij **Edytuj dodatki → Nowy dodatek**. Ustaw **Aktywny: tak**
   i wybierz typ **HTML**. W polu **Wyświetlaj w** wybierz **Koniec sekcji Body**.
3. Kliknij **Wgraj plik**. Aby wkleić zawartość pliku, wybierz
   **Edycja zaawansowana**. Nie wybieraj typu **JavaScript**: IdoSell doda wtedy
   znaczniki skryptu, które już są w pliku.
4. Wybierz języki, podstrony i urządzenia, na których ma się pojawiać
   czat. Uwzględnij ustawienia zgód w sklepie, zapisz i poczekaj na publikację.

## Sprawdź czat po publikacji

Otwórz sklep w oknie prywatnym. Wyślij wiadomość jako klient, odpowiedz w
**Rozmowach** w Convor, a potem sprawdź, czy odpowiedź pojawiła się w oknie
czatu w sklepie. Powtórz próbę na telefonie oraz na stronach i w wersjach
językowych, z których korzystają klienci. Sprawdź też, czy na stronach
pozostałych sklepów ten dodatek nie pobiera skryptu.

Jeśli czatu nie widać, sprawdź ustawienia kampanii i dodatku, dokładną nazwę
hosta, zgody i komunikaty w konsoli przeglądarki. Plik z warunkiem zawiera
kod JavaScript bezpośrednio w HTML. Polityka bezpieczeństwa treści sklepu
(CSP) musi zezwalać na uruchomienie tego kodu. Nie wyłączaj CSP dla całego
sklepu. Jeśli widzisz dwa przyciski czatu, poszukaj drugiej instalacji Convor
w szablonie, innym dodatku lub Google Tag Managerze.

Aby usunąć czat, wyłącz lub usuń dodatek, opublikuj zmianę i sprawdź,
czy czat zniknął ze sklepu.

Zobacz [poradnik Convor](https://convor.io/pl/docs/integrations/idosell-integration)
i [instrukcję Dodatków HTML/JS w IdoSell](https://pomoc.idosell.com/wyglad-i-konfiguracja/dodatki-html-i-javascript).
Testy lokalne i osobny test sklepu demonstracyjnego opisuje
[instrukcja testów po angielsku](../integration-tests/README.md#idosell-demo-smoke-test-manual-opt-in).

# Install Convor chat in IdoSell

[Instrukcja po polsku](./README.pl.md)

Upload a personalized HTML file in IdoSell's **HTML/JS add-ons**. The file
loads chat from `https://cdn.convor.io/widget.js` with your Convor site's
public widget key. It is not a ZIP or an IdoSell Apps package. You do not need
an IdoSell API key, and the add-on does not sync products or orders.

## Prepare the HTML file

1. In Convor, open **Sites** and select your store's site. Go to
   **Widget and domains → Open installation → Installation and security**.
   Copy the entire script under **Embed Code**.
2. Paste it into the [IdoSell file generator](https://convor.io/en/integrations/idosell#idosell-upload-file).
   Your browser creates `convor-idosell-addon.html`. The pasted code is not
   sent to the Website server.

If you prefer the command line, use Node.js 20 or later. No dependencies are
needed. Use the actual `data-key` from your embed code. If the code contains
`data-convor-verification`, also pass its value with `--verification`.

```bash
node idosell/build-addon.cjs --widget-key "$PUBLIC_WIDGET_KEY"
```

The CLI checks the key format and won't overwrite an existing file. Never
use an administrator password or a private API key in place of `data-key`.

## Limit the add-on to one storefront

Use the standard file when the IdoSell campaign can reliably scope the add-on
to the intended storefront. If IdoSell inherits the add-on on other
storefronts, or you need the widget script never to load on another hostname,
generate an HTML file with the exact-host guard:

```bash
node idosell/build-addon.cjs --widget-key "$PUBLIC_WIDGET_KEY" \
  --hostname "$STOREFRONT_HOSTNAME"
```

Pass the hostname alone, without `https://`, a path, or a wildcard. The
guard checks the browser's hostname before requesting `widget.js`. It will not
match a `www` alias or a subdomain. The guard applies only to this Convor
add-on; leave unrelated shared IdoSell settings as they are.

Separately, in Convor's **Widget and domains → Allowed domains**, add the
storefront hostnames without wildcards. Check that each entry shows
**Exact hostname**, then set **Domain policy** to **Only listed domains** and
save. Convor's server checks this list independently. It can stop the widget
from starting on a disallowed hostname, but it does not stop that page from
requesting `widget.js`. The HTML guard handles that part when needed.

## Upload the file

1. In IdoSell, go to **Sklep → Dodatki HTML/JS** (Store → HTML/JS add-ons).
   Create or choose a campaign for Convor, set **Aktywna: tak** and select the
   intended storefront under **Strony**.
2. Choose **Edytuj dodatki → Nowy dodatek**. Set **Aktywny: tak** and choose
   the **HTML** type. Under **Wyświetlaj w**, choose **Koniec sekcji Body**.
3. Use **Wgraj plik** to upload the file. To paste its contents instead, use
   **Edycja zaawansowana**. Do not choose the **JavaScript** type: it adds
   script tags, which are already in the file.
4. Choose the languages, pages and devices that should show the chat. Follow
   your shop's consent settings, then save and wait for IdoSell to publish
   the change.

## Check the chat

Open the published storefront in a private window. Send a visitor message,
reply in **Conversations** in Convor, then check that the reply reaches the
shop's chat window. Repeat on a phone and on the pages and languages your
customers use. If you use the guard, verify that pages on your other
storefronts do not request the Convor script from this add-on.

If the chat is missing, check the campaign and add-on scope, the exact
hostname, consent and the browser console. The guarded file uses inline
JavaScript, so it must run under your store's Content Security Policy.
Do not disable CSP site-wide. If two launchers appear, check for a second
Convor installation in the template, another add-on, or Google Tag Manager.

To remove chat, deactivate or delete this add-on, publish the change and
confirm that the chat no longer appears.

See the [Convor installation guide](https://convor.io/en/docs/integrations/idosell-integration)
and [IdoSell's HTML/JS add-on instructions](https://pomoc.idosell.com/wyglad-i-konfiguracja/dodatki-html-i-javascript).
For offline tests and the separately authorized demo smoke test, see the
[integration test runbook](../integration-tests/README.md#idosell-demo-smoke-test-manual-opt-in).

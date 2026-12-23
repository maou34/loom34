# Aperçus de partage (Facebook, Instagram, WhatsApp…) : configuration nginx

Les robots des réseaux sociaux n'exécutent pas le JavaScript du site : sans cette
configuration, ils ne voient que les balises fixes de `index.html` (le logo LOOM).
Le serveur d'images (`server/sharePreview.js`, service `loom-upload`) sait renvoyer
`dist/index.html` avec le titre, le résumé et la bannière de l'article ou de
l'événement. nginx doit lui envoyer **seulement les robots** ; les visiteurs
continuent de recevoir le site comme avant.

## 1. Reconnaître les robots (contexte `http`)

Fichier `/etc/nginx/conf.d/loom-share-bots.conf` (inclus par défaut par
`/etc/nginx/nginx.conf` sur Ubuntu) :

```nginx
# Robots qui lisent les balises Open Graph pour fabriquer un aperçu de lien
map $http_user_agent $loom_share_bot {
    default 0;
    "~*(facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|Facebot|Instagram|WhatsApp|Twitterbot|LinkedInBot|Slackbot|TelegramBot|Discordbot|Pinterest|SkypeUriPreview|redditbot|Embedly|Iframely|vkShare|Mastodon|Bluesky)" 1;
}
```

## 2. Les envoyer au serveur d'images (bloc `server` de `lgbt-loom.fr`, en HTTPS)

Fichier `/etc/nginx/sites-enabled/loom.conf`, dans le bloc `server` qui écoute en
443, juste **avant** `location / {` (même `try_files` que lui ; le repli sur
`/index.html` passe ensuite par `location = /index.html` et ses en-têtes) :

```nginx
# Pages d'article et d'événement : les robots de partage reçoivent la page avec
# les balises Open Graph remplies (server/sharePreview.js), les visiteurs le site
location ~ ^/(articles|events)/[^/]+/?$ {
    if ($loom_share_bot) {
        proxy_pass http://127.0.0.1:8081/share$uri;
    }
    try_files $uri $uri/ /index.html;
}
```

## 3. Vérifier puis recharger

```bash
sudo nginx -t && sudo systemctl reload nginx
# Un robot reçoit la bannière de l'article…
curl -s -A "facebookexternalhit/1.1" https://lgbt-loom.fr/articles/<slug> | grep 'og:image'
# …un visiteur reçoit toujours la page normale (logo par défaut, le site le remplace ensuite)
curl -s https://lgbt-loom.fr/articles/<slug> | grep 'og:image'
```

## 4. Liens déjà partagés

Facebook garde ses aperçus en cache. Pour un lien déjà partagé, le faire relire
dans le [débogueur de partage](https://developers.facebook.com/tools/debug/)
(« Récupérer à nouveau »).

## Retour arrière

Supprimer le bloc `location ~ ^/(articles|events)/…` (et le fichier
`loom-share-bots.conf`), puis `sudo nginx -t && sudo systemctl reload nginx`.

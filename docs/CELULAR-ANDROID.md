# Nexo PokeBot no Celular Android (Termux + PWA)

Rode todas as suas contas do Nexo PokeBot diretamente no celular Android sem precisar deixar o PC ligado, com consumo minimo de RAM/bateria (modo headless, sem navegador pesado) e sincronizacao segura entre PC e celular pelo Wi-Fi.

---

## 1. Regras importantes do PokeIdle

Antes de comecar, respeite sempre as regras oficiais do jogo:

- **Maximo de 4 contas no total** por jogador (somando PC e celular).
- **Proibido usar VPS, VPN ou proxy**: rode sempre na sua propria rede residencial/movel e no seu proprio aparelho.
- **Nunca rode a mesma conta ao mesmo tempo no PC e no celular**: se duas sessoes conectarem juntas, o servidor derruba a conexao com erro `4001`. O sistema de **Passagem de Turno** do Nexo cuida disso automaticamente pausando a origem antes de iniciar no destino.

---

## 2. Instalando o Termux (apenas F-Droid)

> **IMPORTANTE:** **NUNCA** instale o Termux pela Google Play Store. A versao da Play Store esta desatualizada e sem suporte ha anos, o que impede a instalacao do Node.js 22+.

1. No navegador do celular, baixe o aplicativo **F-Droid** em `https://f-droid.org` (ou baixe o APK oficial do Termux direto no GitHub `termux/termux-app`).
2. Abra o F-Droid, procure por **Termux** (mantido por Fredrik Fornwall) e instale.
3. Abra o Termux apos a instalacao.

---

## 3. Instalacao e pareamento em 1 passo pelo proprio PC (Recomendado)

Com o **PC** e o **celular** no **mesmo Wi-Fi**, voce nao precisa de GitHub, nem digitar IP, PIN ou copiar sessoes na mao:

1. No **Nexo PokeBot** do PC, clique em **Celular** (barra do topo) e ligue **Ligar servidor Celular**.
2. Aponte a camera do celular para o **QR Code** na tela do PC e abra o link (`/celular?code=...`).
3. Na pagina que abrir no celular:
   - Se ainda nao tiver o Termux instalado, toque em **Baixar Termux (F-Droid)**.
   - Toque em **Copiar comando automatico** (`curl -s http://<IP>:17899/s/<codigo> | bash`).
4. Abra o **Termux**, cole o comando e aperte **Enter**.
   - Ele instala o Node.js LTS, baixa o Nexo PokeBot **direto do seu PC** pela rede local (zero `git`, zero GitHub), cria o atalho `nexo`, grava o pareamento automaticamente, **pausa o PC**, **puxa as 4 sessoes** (PokeIdle + Twitch + Kick + configs) e ja comeca a farmar no celular.
5. Abra `http://127.0.0.1:17899` no Chrome do celular (login automatico, sem PIN).

### Instalacao alternativa via GitHub (sem PC na rede)

Se quiser instalar pelo GitHub sem usar o servidor LAN do PC:

```bash
curl -fsSL https://raw.githubusercontent.com/felipegakkeku/nexo-pokebot/main/scripts/termux-install.sh | bash
```

Esse script faz tudo sozinho e pode ser rodado novamente no futuro para atualizar o bot:
- Instala `nodejs-lts` e `git`.
- Baixa (ou atualiza com `git pull --ff-only`) o repositorio em `$HOME/nexo-pokebot`.
- Cria o atalho global `nexo` no terminal do Termux.

---

## 4. Iniciando o bot e instalando como App (PWA)

1. No Termux, digite:
   ```bash
   nexo
   ```
2. O terminal mostrara a URL local (`http://127.0.0.1:17899`), o endereco na rede Wi-Fi (`http://192.168.x.x:17899`) e o **PIN de 6 digitos**.
3. Abra o **Google Chrome** no celular e acesse:
   `http://127.0.0.1:17899`
   - Quando aberto localmente pelo proprio celular em `127.0.0.1:17899`, o login e automatico (zero PIN necessario).
4. Para transformar o painel em um aplicativo na sua tela inicial (PWA):
   - No Chrome, toque no menu dos **3 pontinhos** (canto superior direito).
   - Toque em **Adicionar a tela inicial** ou **Instalar aplicativo**.
   - Confirme. O icone do **NexoBot** aparecera junto aos seus aplicativos.

---

## 5. Pareando Celular e PC via QR Code ou PIN

Com o **PC** e o **celular** conectados na **mesma rede Wi-Fi**:

1. Abra o Hub do Nexo no PC e acesse a aba/modal de sincronizacao mobile para exibir o **QR Code** e o **PIN de 6 digitos** (porta padrao `17899`).
2. No painel mobile do celular (`http://127.0.0.1:17899`):
   - **Opcao A (QR Code):** aponte a camera do celular para o QR Code exibido no PC e abra o link `http://<IP-DO-PC>:17899/?pair=...`, ou informe os dados na aba de pareamento.
   - **Opcao B (Manual):** digite o endereco LAN do PC (ex.: `http://192.168.1.50:17899`) e o **PIN de 6 digitos** na tela de conexao com o PC.
3. Apos parear uma vez, o celular salva a conexao em `.pokebot-mobile-peer.json` na pasta de dados e mostra o status online/offline do PC em tempo real.

---

## 6. Passagem de Turno (PC <-> Celular) sem erro 4001

Use os botoes de passagem de turno para trocar onde suas contas estao farmando sem conflito de sessao:

- **Puxar do PC (`pull-from-pc`)**:
  1. O celular pede ao PC para **pausar** todas as contas ativas no PC primeiro.
  2. O PC exporta os tokens do PokeIdle, Twitch/Kick e configuracoes de farm.
  3. O celular importa tudo e inicia o farm automaticamente no Termux.
- **Devolver para o PC (`push-to-pc`)**:
  1. O celular **pausa** todas as contas locais no Termux primeiro.
  2. O celular envia as sessoes e configuracoes atualizadas para o PC.
  3. O PC importa e retoma o farm automaticamente.

---

## 7. Fallback offline (sem Wi-Fi / sem PC ligado)

Se voce estiver fora de casa ou sem Wi-Fi compartilhado com o PC:

1. No PC (ou no celular), exporte o bundle JSON de sessoes (`nexo-sync-v1`) ou copie os dados da sessao (`nick` e `token`) do jogo.
2. Envie para o celular por cabo USB, Google Drive, Telegram ("Mensagens Salvas") ou arquivo local.
3. No painel mobile do celular, cole ou importe o JSON na area de importacao de sessao (`import-session` / `handoff-in`) e clique em **Iniciar**.
4. Garanta sempre que o bot do PC esteja **Pausado** antes de iniciar a mesma conta no celular.

---

## 8. Evitando que o Android feche o Termux em segundo plano

O Android costuma suspender apps em segundo plano para economizar bateria. Para manter o farm rodando continuamente:

1. **Wake Lock automatico:** ao iniciar com o comando `nexo` (`scripts/termux-start.sh`), o script ativa `termux-wake-lock` automaticamente e libera ao encerrar. Voce tambem pode tocar em **Acquire wakelock** na notificacao persistente do Termux.
2. **Otimizacao de bateria:** abra **Configuracoes do Android -> Aplicativos -> Termux -> Bateria** e selecione **Sem restricoes** (ou **Nao otimizar**).
3. **Fixar app nos recentes:** em alguns aparelhos (Xiaomi/MIUI, Samsung OneUI, Realme, Motorola), abra a tela de apps recentes e toque no cadeado do Termux para impedir que o sistema o feche ao limpar memoria.
4. Para atualizar o Nexo no futuro, basta rodar novamente o script de instalacao ou `git -C ~/nexo-pokebot pull --ff-only`.

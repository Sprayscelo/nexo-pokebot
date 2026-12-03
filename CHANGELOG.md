# Changelog

Uma linha por versão. Ao publicar, mova o conteúdo de "Unreleased" para a nova versão (o workflow usa o texto da seção como nota da Release).

## Unreleased

- **Torre Eterna (suporte completo e Auto-Torre diária)**: motor com as regras oficiais dos 100 andares e das 6 rotações diárias (virada às 18h BRT), travas de segurança dentro da Torre (bloqueia cura/revive, troca de hunt, Auto-Boss, Místico e Safari), mantém a captura dos Pokémon comuns, reordena a equipe automaticamente quando o ativo fica com HP crítico (<= 22%) ou em desvantagem elemental contra o chefe do andar, e traz Auto-Torre diária opcional (alvo seguro automático ou andar 10..100, entrada em 2 passos pelo Centro Pokémon, reserva mínima de Boss Tokens e trava nos últimos 30 min antes das 18h). Nova aba **Torre Eterna** em **Eventos, Bosses & PvP** com status ao vivo, chefes de hoje/amanhã, drops, conquistas e ranking semanal.
- **Modo Celular (Android/Termux + PWA) e Instalador LAN por QR Code**: daemon standalone (`nexo`) para rodar as 4 contas direto no celular (continua farmando no 4G/5G mesmo com o PC desligado ou sem internet), painel PWA responsivo para controle remoto e transferência de sessões PC <-> Celular sem conflito (pausa um lado ao transferir). O servidor do PC agora gera um QR Code e comando curto (`curl -s http://<IP>:17899/s/<codigo> | bash`) que baixa o runtime direto pela rede local, pareia sozinho e já puxa as 4 sessões ao iniciar (`--pull-on-boot`).
- **Sniper sem janela de "Sorteio da Liberação" na tela**: oculta por padrão o pop-up de sorteio sobre o jogo embutido ao dar lances no mercado, mantendo intacto o rastreio completo de ganhos/perdas no Sniper; há uma caixa de seleção no card do Sniper para reexibir a janela na hora sem recarregar.
- **Sem iniciar ou trocar hunt sozinho com automação desligada**: o bot não força mais uma hunt antiga salva ao reconectar (`welcome`) e não puxa a conta para fora do Centro Pokémon quando você foi manualmente ou com a cura automática desligada; em caso de morte durante o farm, continua recuperando apenas para a hunt em que a conta estava.
- **Sino com abas de Pendências e Notificações**: corrige a lista vazia do sino quando havia pendência de voto diário, adiciona aba **Notificações** (capturas agrupadas por conta, shinies, drops e avisos com filtro por conta), selo por conta nas abas, resumo no tooltip e canal **Sino** configurável em **Sons e alertas**.
- **Configurações reorganizadas, fluxos das contas e PvP compacto**: modal de Configurações com busca de opções, edição contextual por conta sem perder ajustes em respostas atrasadas, cópia seletiva para contas marcadas com aviso de falhas, preservação do jogo aberto ao alternar entre os 4 modos (só a confirmação do Eco inicia Headless), ações diretas na Grade, reordenação de cartões entre colunas, cor de destaque por conta separada do tema global e resumo de PvP na fila mais compacto.
- **Busca digitável e troca direta de hunt**: seletor digitável para hunts, itens e espécies no Hub e no painel web com troca direta.

## 1.0.26

- **Top Catch** prioriza as hunts liberadas de menor nível no modo Mais rápido. Depois de capturar uma espécie nova na semana, mantém a próxima troca planejada mesmo ao passar pelo Centro Médico.
- **Sniper do Mercado** ganhou filtros separados para nota decimal do Pokémon, potência, IV total e nível de treino.
- **Leilão dos Banidos** permite definir um teto em Gemas por lote e dar lances automáticos com base no mínimo atual do jogo.
- **Hub** alterna entre celular e PC conforme o espaço disponível. O zoom vale para ambos, e o modo celular ocupa a largura da coluna. O arraste salva a ordem das telas, a troca de conta dá prioridade ao jogo e as automações ficam em um modal no menu de três pontos.

- **Avisos do Raid e do Showdown na hora certa**: o aviso de "Raid Gigantamax fechando" saía todo dia; agora só vem na segunda às 16h (BRT) e o Showdown só na quarta às 20h. Os próximos eventos mostram o dia ("Segunda", "Quarta") em vez de sempre "Hoje".
- **Outros avisos desligáveis**: em Sons e alertas, o bloco "Outros avisos" liga ou desliga cada tipo: rotina (conexões, trocas), alertas de conta, avisos de live, evento fechando, depósito cheio, pity de shiny e ginásio perdido. As mensagens de rotina agora nascem desligadas no aviso flutuante (continuam na Atividade).
- **Troca de /hunt com "Desligar"**: no card Hunt e objetivo, a linha "Troca automática de /hunt" tem Desligar, Só avisar e Trocar sozinho. Desligar também zera o objetivo de coleção, para nada mudar de hunt sozinho.
- **Poção otimizada considera a Golden Potion**: ela ficava com cura zero na conta e nunca era escolhida, então o cálculo parava na Ultimate. Agora a cura vem do que o jogo informa (healAmount/healPct) e, sem esse dado, a Golden é tratada como cura total.
- **Grade sem rolagem e "Embaixo" de verdade**: as 4 telas dividem sempre a área inteira (2x2, Destaque, Colunas ou Linhas), sem barra de rolagem. O resumo "Embaixo" fica embaixo em qualquer tamanho de tela, e em tela baixa vira uma faixa só com o Pokémon e os 4 números.
- **Barra de janelas e brilho no resumo**: modo de exibição, posição da sidebar, layout da grade, resumo e ordem das contas agora ficam juntos numa barra só, do lado esquerdo, em vez de espalhados nos dois lados do topo. Os chips do resumo e o card de PvP ganharam brilho na própria cor, o PvP mostra o rank quando o jogo informa (ex.: Diamante I) e a tela deixa de pedir snapshots novos enquanto o anterior ainda não voltou.
- **Resumo da conta renovado e interface do jogo a 70%**: o resumo ganhou cards coloridos de XP/h, lucro, capturas e shinies, barra de XP do Pokémon, buffs da Twitch e Kick mais finos e um bloco de PvP com PR, rank (quando o jogo informa), fila e as 5 últimas partidas (V e X). O jogo embutido agora abre com a interface a 70% no layout de computador (opções 50 a 100%, Auto e layout de celular no menu e em um botão na barra de cada conta).
- **Monitor de PvP**: a fila ranqueada para sozinha quando a sessão começa a dar prejuízo. O cálculo usa o PR que o jogo realmente dá (cerca de +13 na vitória e -9 na derrota, equilíbrio perto de 41% de vitórias) e para por três motivos: derrotas seguidas acima do que a taxa de vitória da conta explica (4 a 7, menos quanto mais ela vence), últimas 10 partidas abaixo do equilíbrio com saldo negativo, ou queda grande de PR desde o melhor ponto da sessão. Ligado por padrão, com sensibilidade Cauteloso, Equilibrado ou Tolerante; para recomeçar, desligue e ligue a fila.
- **Som de captura**: um "plim" baixinho a cada captura comum, com no máximo um a cada 0,7 s mesmo com várias contas. Shiny continua com o som próprio. Configurável como os outros alertas (Som, Hub, Windows, volume próprio, trocar por link ou voltar ao padrão); nasce com volume em 35% e sem aviso no Hub nem no Windows.
- **Telas mais legíveis**: nenhum texto abaixo de 11px, botões com contraste suficiente em todas as cores de destaque e de conta, e cores dos botões acompanhando o tema. No modo fundo os cartões ficam sólidos, então o desenho não passa por trás dos números; menus e janelas por cima deixaram de usar desfoque, que pesava na placa de vídeo.
- **Grade em colunas**: quando a tela de uma conta fica estreita, o resumo desce para baixo do jogo sozinho (antes o jogo virava uma faixa fina) e volta para o lado quando a tela alarga. Rótulos da barra da grade por extenso e com dica.
- **Grade legível em qualquer tamanho**: cada tela tem um mínimo útil (330 px de largura, 280 a 400 px de altura conforme o layout); sem espaço, a grade rola em vez de espremer o jogo numa faixa baixa (Linhas) ou numa coluna estreita (Colunas), com a barra de ferramentas fixa no topo. O resumo "embaixo" passa para o lado em tela larga e baixa e fica só com Pokémon e 4 números em tela baixa e estreita; os KPIs não cortam mais o rótulo, o botão Headless não sai da borda, "Drops da sessão" não cai mais sobre "Buffs das lives", e o topo mostra o nome das contas e cabe em uma linha em janela estreita.
- **Atividade sem repetição**: a mesma mensagem de rotina em sequência vira uma linha com ×N. "Conectado" mostra o nome da hunt em vez do endereço técnico e não abre mais aviso flutuante.
- **Menos trabalho em segundo plano**: o resumo de cada tela não é mais redesenhado a cada segundo, e com o Hub minimizado ou na bandeja a tela é redesenhada a cada 10 s (alertas de shiny e som continuam na hora).
- **Navegador do bot sem porta de depuração**: o perfil separado do bot (login e jogo) deixou de abrir a porta de depuração remota, que qualquer programa do seu usuário poderia usar para controlar o navegador e ler as contas logadas. O bot agora fala com o navegador por um canal privado que só ele tem. Em troca, o navegador aberto pelo bot fecha junto com o bot (antes ele ficava aberto sozinho). Seu Chrome de uso diário não é afetado.
- **Sessão e tokens criptografados**: o arquivo de sessão e os tokens de live (Twitch/Kick) na configuração agora ficam criptografados no disco (AES-256-GCM), com a chave protegida pelo DPAPI do Windows: só a sua conta do Windows, neste PC, abre. Arquivos antigos em texto puro são convertidos sozinhos na primeira leitura. Sem DPAPI disponível, o app segue funcionando como antes e avisa no log.

- **Painel local protegido por token**: a API em `127.0.0.1` agora só responde a quem tem o token da execução (gerado a cada abertura). O botão **Abrir painel** do Hub e o endereço mostrado no console já levam o token; digitar `127.0.0.1:17890` direto no navegador mostra a página de acesso protegido. Outros programas da máquina não conseguem mais comandar o bot.
- **Dados fora do OneDrive**: sessões, cookies, perfis de navegador e configurações passam a ficar em `%LOCALAPPDATA%\Nexo PokeBot` em vez da pasta do programa (que no Desktop é sincronizada com a nuvem). Na primeira abertura os dados antigos são movidos sozinhos, com conferência antes de apagar a origem; se algo estiver em uso, tenta de novo na próxima vez. `NEXO_DATA_DIR` troca o local.

## 1.0.25

- **Correção urgente**: na 1.0.24 o Hub podia abrir em branco (só aparecia "Altura: média"). Era o botão de altura do card Últimos eventos apagando a página. Corrigido.
- **Mochila**: a Golden Potion agora aparece sempre, mesmo com quantidade 0.
## 1.0.24

- **Novo logo**: Pokébola azul flat com o N personalizado, sem o brilho e o relevo 3D. O ícone do app, da janela e do atalho foram atualizados.
- **Download de atualização não trava mais**: se a conexão parar, o Hub retoma de onde estava (até 5 tentativas) em vez de ficar parado em 13%. Se não der, mostra a mensagem de erro.
- **Avisos do Windows**: aviso quando a atualização do main está pronta para aplicar e quando o download de uma Release falha.
- **Últimos eventos com altura ajustável**: botão no cabeçalho alterna entre automática, baixa, média e alta.
- **Fonte uniforme**: botões e controles que ainda usavam a fonte antiga agora seguem a do Hub.
## 1.0.23

- **Hub acompanha o main sem esperar Release**: a cada 15 minutos (e ao abrir) o Hub confere commits novos no GitHub, baixa em segundo plano e mostra "Atualização pronta: N mudanças". Aplica ao reiniciar ou pelo botão "Reiniciar e aplicar". Mudanças de dependências continuam só pelas Releases.
- **Visual mais limpo**: fonte Segoe UI Variable, rótulos sem caixa alta, menos negrito e números alinhados.
- **Menos repetição**: saíram os cards "Gasto vs Bruto" e "Shinies sessão", o nick repetido no painel do Headless e buffs/drops duplicados.
- **Últimos eventos com filtro**: o painel do Headless mostra capturas e você escolhe o que entra.
- **Fundos novos**: gradientes, tipos de Pokémon e cores próprias (sempre escuro).
- **Reposição sem teto**: alvo de bolas, poções e revives não para em 5000, e dá para escolher abaixo de quanto o bot compra (vazio usa 35% do alvo).
- **Telas mais justas**: destaques não encostam nos cards e telas estreitas usam menos colunas.
## 1.0.22

- **Ficha completa do shiny de qualquer treinador**: clicar num shiny anunciado no servidor pede a ficha ao jogo (o mesmo pedido do clique no anúncio, sem abrir janela no jogo aberto) e mostra nota, IV, qualidade, potência, HP de combate, poder e os stats atuais com o IV de cada um. Anúncios de antes desta versão seguem só com espécie e nível.
- **Nome certo no aviso de shiny que escapou**: o aviso mostra o nome do Pokémon em vez de "Shiny", tirando o prefixo que o jogo às vezes manda e buscando pela espécie quando o nome vem vazio.
- **Sem falso "Shiny escapou" no centro**: em centro, casa, praça ou arena a contagem de fuga fica parada e recomeça quando o bot volta ao campo.
- **Gráficos na cor da própria conta**: telas da grade, cartões dos Painéis 2x2 e o painel do Headless usam a cor da sua conta, não a da conta selecionada.
- **Clique na conta troca o foco da grade**: no layout Foco a conta clicada vira a tela grande; com uma tela maximizada, ela passa a ser a maximizada; nos outros layouts uma conta oculta entra no lugar da ativa.
- **Listas suspensas no tema escuro**: as opções dos seletores abriam brancas com texto claro; agora seguem o tema.

## 1.0.21

- **/hunt já vem no Hub**: na primeira abertura o Hub baixa o /hunt da Chrome Web Store oficial para a pasta `.pokebot-hunt-ext`, carrega em todos os navegadores das contas e no avaliador headless, e confere atualização uma vez por dia. Não precisa mais instalar a extensão no Chrome. Sem internet, segue com a cópia que já tiver (ou com a do Chrome, se houver).
- **Vote & Ganhe só no aviso**: a barra saiu de Ações rápidas e os botões que abriam o IdleHub.io num navegador sem login foram retirados. Quando o voto libera, chega a notificação e o aviso no sino pedindo para votar pelo jogo.
- **Auto-update enxerga correções na mesma versão**: o pacote da Release agora leva o commit de onde saiu (`build-info.json`). Se a mesma versão for publicada de novo a partir de outro commit, o Hub oferece a correção ("Correção da vX disponível"). Vale a partir das instalações que já tiverem esse arquivo.

## 1.0.20

- **Sniper de Pokémon por nível (Gold e Gemas)**: monitoramento automático da vitrine oficial do Mercado da Comunidade (`market.listar` / `vitrine` / `market.comprar`) com filtro de nível mínimo e máximo, espécie opcional (ou qualquer Pokémon), opção **Só Shiny**, teto de preço, proteção contra anúncios da própria conta, respeito às reservas de saldo e reagendamento automático pós-retenção.
- **HUD do Sniper**: seletor `Item` / `Pokémon` na aba **Automação** para configurar regras por nível e acompanhar ofertas e compras recentes.
- **Compra automática espera o sorteio**: entrar no sorteio de um anúncio não conta mais como compra. O pedido fica como "Pedido enviado" ou "No sorteio", a regra mostra quantos estão aguardando, e só soma em "comprados" quando o jogo confirma (`mktSorteio` fim ou `marketComprado`). Perdeu o sorteio, foi recusado ou ficou sem resposta em 90s: aparece no histórico e no registro, sem gastar o limite da regra. O mesmo anúncio não é pedido de novo enquanto a disputa estiver aberta.
- **Consultor de Economia**: card novo na aba **Automação** que sugere, para cada Pokémon fora da equipe, se vale mais vender no mercado, evoluir, sacrificar ou mandar para o depot, com o motivo e os números (valor de depot, nota, pontos de sacrifício e preço estimado por vendas parecidas). A mochila mostra a média de 7 dias de cada item, o valor total e a saída no mercado. Filtro por sugestão e botão para desligar por conta. Só sugere: nada é vendido sozinho.
- **Base de mercado no PC**: o Hub lê o histórico global do mercado a cada 20 minutos (uma conta por vez, as outras aproveitam) e guarda as vendas dos últimos 30 dias em `.pokebot-market-base.json` na pasta do Hub, junto com o catálogo de espécies do jogo em `.pokebot-species-cache.json`. Históricos que você abre no jogo embutido também entram na base.
- **Forma final no consultor**: cada Pokémon mostra para onde evolui no fim (sem mega e até o nível 2.500), a nota que teria lá, as pedras do caminho com o preço médio e quanto a forma final vende no mercado. Entra a sugestão **Guardar** quando a nota final ou o valor da forma final compensam. **Evoluir** agora compara o mercado do evoluído (menos a pedra) com o valor de hoje, porque o depot paga pela espécie de captura e evoluir não muda esse valor. A sugestão de **Mercado** já desconta a taxa de 15% e a diária do anúncio.
- **Destino dos drops**: opção no Consultor que decide o que fazer com cada Pokémon que cair no depot depois de ligar: guardar na coleção (nota final ou valor da forma final acima do que você configurar), anunciar no mercado pelo preço da média (com % do preço, dias, lucro mínimo sobre o depot, confiança mínima e limite de anúncios por hora) ou o resto (deixar ou vender no depot). Modo **Só mostrar** (padrão) ou **Fazer sozinho**, uma ação a cada 2,5s. Nunca mexe em equipe, coleção, casa, Exp. Share, fila do Treinador, inicial; shiny, lendário e potência 5 vão para a coleção. Avisa quando a venda automática do depot do jogo está ligada, porque ela vende antes do Hub decidir.
- **Resumo de quando você esteve fora configurável**: o resumo ganhou caixas para escolher o que destacar (farm, shinies, compras e vendas, drops, lives e erros). As recompensas das lives vêm desligadas de início.
- **Compras e vendas no registro**: vendas suas no mercado e compras feitas fora do sniper aparecem no registro e no resumo de ausência.
- **Ficha do shiny com dados de verdade**: o card do shiny mostra raridade, tipo, status base, forma final e o preço de shinies da espécie na base de mercado. Quando o shiny é de uma conta do Hub, mostra também nota, IV, qualidade, potência e onde ele está. O campo "looktype" sumiu da ficha.
- **Hub mais leve**: o Consultor manda só o resumo a cada atualização da tela e a lista completa só com o card aberto (no máximo a cada 15s); as contas dividem a mesma base de mercado na memória e o arquivo grande só é lido quando muda. A tela só reescreve textos, classes e blocos quando o valor muda, e o relógio dos botões de Centro e Trocar hunt roda em décimos só durante a contagem.
- **Medidor de desempenho**: `Ctrl+Shift+D` abre um painel com CPU da GPU, do processo principal e da tela, atraso do processo principal, custo e tamanho do snapshot, tempo para desenhar a tela e mudanças no DOM por segundo, cada um com a sua meta e botão para copiar os números.

## 1.0.19

- **Treinador Automático (Exp. Share e Casas)**: fila configurável de Pokémon com nível alvo e estratégia em escadinha (de X em X níveis) ou sequencial, trocando Exp. Share (`70050`) respeitando o cooldown oficial de 60s e alocando Pokémon da Equipe/Coleção nos postos livres das Casas ativas sem mexer em Pokémon fora da fila.
- **Sniper do Mercado da Comunidade (Gold e Gemas)**: monitoramento automático de anúncios em `market.itens` e `market.item` com teto de preço, limite de quantidade, modo compra automática ou alerta, reservas mínimas de Gold e Gemas, reagendamento automático pós-retenção (`compravelEm`) e proteção contra anúncios da própria conta.
- **Interface e logs**: novos cards dedicados na aba **Automação** para gerenciar fila de treino e regras do sniper, além de categorias de registro e notificações específicas.

## 1.0.18

- **Notificações, categorias e cor por conta**: separação da categoria **Lives** no registro e nos avisos, remoção do alerta obsoleto de `"exige clique no navegador"`, toasts reposicionadas no topo direito (com escolha de posição no menu `⋯` e desvio automático do painel fixado), e destaque pela cor selecionada de cada conta.
- **Card do Shiny sob demanda e histórico**: toast de Shiny no servidor abre o card completo ao clicar (também disponível em **Últimos shinies do servidor**), com registro deduplicado em `.pokebot-shiny-history.jsonl` para consultas e análises futuras.
- **Filtros de Drops & Capturas**: personalize quais categorias notificam (Stones comuns ficam ocultas por padrão), itens específicos que sempre notificam e avisos de espécie nova.
- **Captura Pokédex, Top Catch e VIP**: correção da resolução de `speciesId` por nome nos modos de coleção, desbloqueio de arremessos em contas VIP com `autoBallAteCapturar`, sincronia de relógio nos corpos caídos, rotação de mapas estagnados e proteção de caídos/Shinies antes de trocar de mapa ou ir ao Centro Médico.
- **Motor de Lives e baús +50**: ajuste na janela de 55s dos pings da Twitch (para não pular minutos), separação de HLS/Spade da fila de GQL/429, suporte a lives da Kick sem `vod_id`, histerese nos buffs inteligentes e watcher automático de caixinhas mais leve.
- **Interface**: removido o botão duplicado de abrir jogo embutido fora da grade.

## 1.0.17

- Trocar de conta com o jogo embutido não congela mais a tela: as telas das contas ficam empilhadas e seguem rodando, então a troca é imediata e o jogo não precisa ser redimensionado de novo ao voltar.

## 1.0.16

- Cards com alça de arrastar: mude a ordem dentro de cada aba. A ordem fica salva (e vai junto nos Layouts); "Ordem padrão" no rodapé da aba desfaz.
- Cor de destaque por conta: cada conta tem a sua (azul, esmeralda, laranja e violeta de saída), no número da aba, no cabeçalho e na grade. Troque em Mais opções > Cor da conta; "Usar em todas" volta para uma cor só.
- Troca de aba mais leve com o jogo embutido: a aba aparece na hora e os dados chegam no quadro seguinte, cards fora da tela não são desenhados, e a barra sobre o jogo deixou de usar desfoque (que pesava a cada quadro do jogo).

## 1.0.15

- **Painel com largura arrastável**: no modo Painel + Jogo, arraste a borda direita do painel para alargar (até 72% da janela); duplo clique volta ao tamanho padrão.
- **Cards que fecham e recolhem**: cada card tem ⌄ para recolher (clicar no título também) e ✕ para fechar. Os fechados aparecem no rodapé da aba em **Cards fechados** e voltam com um clique. Layouts salvos guardam os cards e a largura do painel.
- **Layout que se ajusta à largura**: com espaço sobrando, os cards ficam lado a lado (2 colunas a partir de 900 px, 3 a partir de 1400 px) e os números de Desempenho, Mochila e Ações rápidas se espalham em mais colunas.
- **Visão geral só com dados**: ganhou o card **Buffs das lives** (tempo de XP, Captura e Shiny na Kick e na Twitch, bônus somado e próximo resgate) e uma etiqueta com o objetivo de coleção no card Pokédex e Top Catch.
- **Configuração foi para Automação**: o novo card **Hunt e objetivo**, no topo da Automação, reúne a troca de hunt, o Centro Médico e o objetivo de coleção (Normal, Completar Pokédex, Top Catch) com o trajeto.
- **Tela Headless**: a coluna da direita mostra também os buffs das lives e os últimos eventos preenchem a altura.

## 1.0.14

- **Poção mais econômica (restock otimizado)**: nova opção em **Poção para comprar**. Calcula o gold por HP que cada poção cura de verdade no Pokémon ativo (o que passa do HP que falta abaixo do limiar se perde) e compra e põe em 1º na fila do "Usar Poções" a que rende mais. Em Pokémon de muito HP a Small vira uma por segundo e sai mais cara que uma Hyper ou Ultimate; poção que cura menos de 10% do HP fica por último. O registro avisa quando a escolha muda.
- **Economizar Pokébolas** (desligado por padrão): para de forçar Ultra Ball em Pokémon de nível alto e respeita a **Bola dos arremessos**; na Automática usa Great (ou Poké sem gold). A tela avisa que isso pode deixar escapar shiny, já que o shiny é sorteado no arremesso.
- **Prioridade no restock**: com pouco gold, compra primeiro poção, depois revive e por último bola, para o farm não morrer por falta de cura.
- **Vigia do jogo travado**: se o jogo embutido ficar preso na tela de carregamento por 60 s (ou a página não carregar), recarrega sozinho e espera mais a cada vez, até 5 min; da 2ª vez em diante recarrega sem cache. Não mexe com o aviso de conta aberta em outro lugar.
- **Fila de PvP ranqueado** (Automação > Farm, desligada por padrão): entra na fila e volta depois de cada partida, respeitando a espera do jogo, mesmo sem VIP. Cada partida vai para o registro com o placar da sessão.

## 1.0.13

- **Bola do shiny revista**: o PokeIdle sorteia o shiny na hora do arremesso (o brilho só aparece quando a bola sai e, se ela não fecha, o shiny vai embora com o corpo). Não existe marca de shiny no caído antes da bola, então a opção **Bola shiny** saiu do Hub, do painel web e do HUD do userscript. A bola que tenta segurar o shiny é a **Bola dos arremessos** (antes "Bola comum"): bola melhor segura mais shinies e custa mais. Os textos de versões anteriores que falavam em "detecção de Shiny antes do arremesso" e "Bola Shiny" não valem mais.
- **Shiny que escapou** agora mostra de qual bola ele escapou, no registro e no sino do Hub.
- Avisos de **Economia do servidor** e **Feed de campo indisponível** reescritos: o que esses modos limitam é achar os caídos (o bot passa a usar os eventos de batalha e pode perder alguns), não a detecção de shiny.
- **Barra sobre o jogo solta**: arraste pela alça ⠿ para colocar a barra em qualquer ponto do jogo embutido (a posição fica salva; duplo clique na alça volta para cima). No menu ⋯ ela aparece como **Solta**, ao lado de Em cima, Embaixo e Desligada.
- **Zoom do jogo ajustado à tela**: em telas baixas da Grade (Linhas, Destaque 1+3, 2x2) o jogo embutido afasta o zoom sozinho para o mapa continuar visível. Dá para desligar em ⋯ > **Ajustar zoom do jogo à tela**.
- **Botões do topo conforme o estado**: farmando, some o **Iniciar Headless**; pausado, ele vira **Retomar Headless**; com o jogo aberto, o botão vira **Voltar para Headless**. O mesmo vale para o botão da tela Headless na Grade.
- **Tela Headless da Grade** ocupa a altura toda e mostra até 10 eventos recentes. Os cartões de **Painéis** ganharam títulos (Buffs das lives, Eventos recentes), números curtos (360 mil, 1,2 mi), **Lucro/h** em vermelho quando negativo e rótulos em português (Abates, Tempo/abate, Captura/abate, Tempo ativo).
- **Automação organizada por grupos**: Farm, Lives e Conexão nas rotinas; Captura e mercado, Hunt e coleção e Lives nas preferências. A **Bola dos arremessos** mostra nomes legíveis (Automática pelo gold, Poké Ball, Great Ball...).
- Textos mais claros: topo sem o contador de pings, "Economia do servidor ligada" só aparece quando está ligada, KPIs sem abreviações ("treinador", "poções · revives", "1 shiny") e logs de restock com acentos e o mesmo nome do campo da tela.

## 1.0.12

- **Completar Pokédex** captura espécies ainda sem registro e busca outra hunt quando termina as pendências do mapa.
- **Top Catch semanal** usa as capturas da semana, inclusive para espécies já registradas na Pokédex. Após uma captura nova, prioriza outro mapa elegível. O Hub e o painel web mostram prazo, progresso, marcos e posição quando o servidor disponibiliza o ranking.
- Nos dois modos, o usuário pode priorizar XP/h, ouro/h, shiny/h ou capturas rápidas. As três primeiras metas usam o ranking do `/hunt` quando disponível. Ao ativar um modo de coleção, o bot desliga a captura VIP do jogo que lançaria bolas fora do objetivo.
- **Lives Twitch e Kick** compartilham uma fila de requisições por plataforma. Ao receber HTTP 429, o bot respeita `Retry-After` e segura também as requisições já enfileiradas de outras contas. Sem esse cabeçalho, aplica espera progressiva.

## 1.0.11

Gestores de buffs da Kick e da Twitch desvinculados por padrão (com sincronização opcional):

- **Kick e Twitch independentes por padrão (`src/modules/live-rewards.js`, `gui-server.mjs`, `renderer.html`, `renderer.js`, `hub-ui.js`, `gui-dashboard.html`)**: cada plataforma agora gerencia exclusivamente a própria meta (`XP -> Captura -> Shiny`), sem travar resgates da Twitch quando falta tempo na Kick (nem vice-versa).
- **Sincronização opcional (`Sincronizar ordem dos buffs entre Kick e Twitch`)**: adicionada opção desligada por padrão em **Automação** (`liveSyncPlatforms`) para quem desejar fazer uma plataforma aguardar a outra concluir o buff atual antes de avançar para o próximo.

## 1.0.10

Gestão inteligente coordenada entre Kick e Twitch, novos sons padrão de alerta, correção de áudio no jogo embutido e ajustes de interface:

- **Gestão inteligente de buffs individual para Kick e Twitch (`src/modules/live-rewards.js`, `gui-server.mjs`, `renderer.js`, `hub-ui.js`)**: a meta (ex.: 24h ou 30 min para manter ligado) agora vale individualmente em cada plataforma porque os bônus se somam (+15% Kick + 15% Twitch). O bot prioriza a Kick e depois a Twitch em ordem fixa (`XP -> Captura -> Shiny`), acumula pontos sem vazar para o próximo buff durante o resgate otimista e só avança para o próximo buff quando a meta do buff atual estiver preenchida nas duas plataformas ativas. As barras dos cartões `Painéis` e o resumo da aba `Lives` também refletem o progresso combinado das duas plataformas e mostram quando uma plataforma está aguardando a outra.
- **Novos sons padrão de alerta (`src/electron/main.mjs`, `src/electron/renderer.js`)**: os 4 alertas principais já vêm pré-configurados com os sons do MyInstants (baixados e cacheados automaticamente em `.pokebot-sounds/` no primeiro uso, com fallback para bipe offline): **Erro** (`Low HP Pokemon`), **Shiny capturado** (`Pokemon Item Received`), **Drop raro** (`Ex Pull`) e **Shiny fugiu** (`Pokemon Escape`).
- **Áudio confiável no jogo embutido e em segundo plano (`src/electron/main.mjs`, `renderer.js`, `preload.cjs`, `gui-server.mjs`)**: habilitado `autoplay-policy=no-user-gesture-required` globalmente (inclusive nas webviews embutidas ao desmutar), removido `backgroundThrottling` da janela principal para alertas nunca travarem em 2º plano, adicionado fallback WebAudio (`AudioContext.decodeAudioData`), sincronização imediata de configuração entre janelas soltas, captura de `drop.raro` de Casa/Bicicleta Lendária ou Mítica via `recentRare` sem perda por filtro/sobreposição e registro de `shiny.captura` da própria conta (como Shiny chocado de ovo no jogo embutido).
- **Correções visuais na Grade e no topo (`src/electron/renderer.html`, `icons.js`, `renderer.js`, `styles.css`)**: corrigido o ícone duplicado no botão **Maximizar tela** dos slots na Grade (e hidratação idempotente em `icons.js`) e destacado o botão **Apoiar** no topo com coração maior preenchido em rosa e rótulo legível.

## 1.0.9

Correção definitiva das fotos/sprites de Pokémon e Shinies em todo o Hub, notificações, Mini-HUD e Painel Web:

- **Conversão completa dos IDs internos do PokeIdle para a National Dex (`src/headless/protocol-engine.mjs`, `gui-server.mjs`, `renderer.js`, `hub-ui.js`, `minihud.js`, `gui-dashboard.html`)**: resolve automaticamente Pokémon de Hoenn e gerações seguintes (`13xxx`, como Snorunt `#13361 -> #361`), todas as 58 variantes de Outland (`2001..2058` e legadas `10501..10547`, como Ancient Pupitar `#2033 -> #247`), Megas (`3xxx`, `9xxx`, `14xxx`), formas regionais/especiais (`1479`, `4xxx..12xxx`, Ogerpon `8017/9017/12017 -> #1017`) e fallback por nome quando o anúncio não informa `speciesId`.
- **Fallback automático em 4 níveis para sprites**: se um sprite pixel falhar ao carregar, qualquer imagem de Pokémon no Hub (abas, Desempenho, Atividade, toasts, Painéis, Headless, barra do jogo e Mini-HUD) tenta automaticamente `other/home/shiny`, `other/official-artwork/shiny` e sprite normal antes de desistir, sem quebrar ícones.

## 1.0.8

Correção de falso positivo no alerta **"Shiny visto e não capturado"** e controle de **volume individual por alerta**:

- **Filtro completo de entidades não selvagens no campo (`src/headless/protocol-engine.mjs`, `src/headless/gui-server.mjs`)**: Pokémon pertencentes a outros jogadores no Centro Médico / Praça (`b.dn`), pets em treino na Casa (`b.ti`), Pokémon de PvP (`b.eq`), bonecos de treino (`b.bn`), NPCs (`cura`/`tm`/`depot`), Boss Arena e Arena Mística agora são ignorados na captura, no contador de Shinies vistos e no alerta de Shiny perdido, evitando falsos alertas como pets de nível alto de outros treinadores.
- **Proteção contra frames atrasados da Praça e sincronização de `shiniesSeen`**: deltas `campo` com tag de sala (`m.sl`) de outra cena são descartados (igual ao `deltaDaCenaAtual` do jogo), o campo é limpo ao receber um novo `welcome` e `shiniesSeen` passa a usar exatamente a mesma lista validada de Shinies selvagens que o rastreador de Shiny perdido.
- **Volume individual por alerta (`src/electron/main.mjs`, `renderer.html`, `renderer.js`, `styles.css`)**: cada um dos 6 alertas (Shiny perdido, Shiny capturado, Drop raro, Erro, Caixinha +50 e Voto) agora tem seu próprio controle deslizante de volume (`0%` a `100%`) com botão **Testar** ao lado, combinado com o **Volume geral** e salvo em `.pokebot-sounds/sounds.json`.

## 1.0.7

Interface nova do Hub, pensada para acompanhar as 4 contas de relance, e alerta de shiny visto e não capturado:

- **Shiny que escapou (`src/headless/gui-server.mjs`)**: quando um shiny aparece no campo e some sem captura (fugiu, o corpo expirou ou a bola falhou), vira um evento próprio no registro, no Hub e no Windows. O som pode ser trocado por qualquer link do myinstants.com ou de um arquivo .mp3.
- **Alertas por evento**: shiny perdido, shiny capturado, drop raro, erro, caixinha da live e voto diário. Cada um escolhe entre **Som**, **Hub** e **Windows**; a notificação do Windows sai com o Hub minimizado e o clique leva direto para a conta.
- **Bandeja**: o ícone muda de cor pelo estado das contas (verde, amarelo, vermelho), o menu mostra XP/h, ouro/h e shinies de cada conta e liga o mini-HUD.
- **Temas escuros e cor de destaque**: Marinho, Grafite, Preto OLED e Alto contraste, com 6 cores de destaque, no menu **⋯** do topo.
- **Topo enxuto**: abas de conta com o sprite do Pokémon ativo e borda pelo estado, ícones no lugar dos textos e a central **Precisa de você** (sino), que junta avisos de modo com botão **Corrigir**, erros, contas pausadas, caixinha para resgatar, voto e shinies que escaparam.
- **Números grandes**: XP/h, Lucro/h e Shinies no topo do Desempenho, com minicurva e tendência.
- **Painel vivo no Headless**: a tela de cada conta sem jogo aberto mostra Pokémon com anel de HP, ritmo, últimos eventos e drops da sessão.
- **Jogo embutido mais integrado**: barra fina sobre o jogo com HP, XP/h, lucro, abates e shinies (em cima, embaixo ou desligada); na Grade, os avisos aparecem dentro da tela da conta.
- **Registro legível**: filtros (Shiny, Recompensas, Avisos, Erros), busca, conta escolhida ou as 4, repetições agrupadas e hora relativa.
- **Layout livre**: Atividade fixa numa coluna ao lado (tecla **A**), **Só Painel** em até 3 colunas montadas arrastando as abas, layouts com nome e qualquer aba numa **janela solta**.
- **Mini-HUD**: janela pequena sempre visível com as 4 contas (tecla **H** ou pela bandeja).
- **Configuração que salva sozinha**: aviso "Salvo às HH:MM" com **Desfazer**, selo mostrando que a regra vale só para a conta escolhida e cópia para as outras contas com confirmação. O guia longo virou dicas ⓘ ao lado de cada opção.
- **Enquanto você estava fora**: depois de 30 min longe, um resumo por conta no lugar da rajada de avisos.
- **Atalhos de teclado**: 1 a 4, S/G/P/C, A, B, H, M, [ ] e **?** para ver a lista.

## 1.0.6

Atualização que aplica de verdade, aviso proativo de versão nova, grade livre das 4 contas, sequência de lives contada pela Twitch e gestor de buffs redesenhado:

- **Atualização que aplica (`src/desktop/updater.mjs`, `src/electron/main.mjs`)**: o script que troca os arquivos morria junto com o Hub ao fechar, e o app reabria na versão antiga. Agora ele roda fora da árvore de processos do Hub, e na abertura seguinte o Hub confere se a versão nova entrou (avisa com o caminho do log se não entrou). **Quem está na 1.0.4 ou 1.0.5 precisa baixar este ZIP e extrair por cima da pasta uma vez**; depois disso as atualizações aplicam sozinhas.
- **Launcher proativo**: o Hub confere versão nova a cada 30 min, mostra uma faixa no topo com **Atualizar agora**, **Novidades** e **Depois**, e manda notificação do Windows. Depois de atualizar, a faixa confirma a versão nova.
- **Grade livre (`src/electron/renderer.*`, `styles.css`)**: layouts 2x2, Destaque 1+3, Colunas e Linhas; divisórias que redimensionam (duplo clique centraliza); arrastar uma tela pela barra para trocar de lugar; maximizar e ocultar telas. Tudo fica salvo.
- **Som por conta**: ícone de alto-falante em cada aba e em cada tela (vermelho mudo, verde com som, pulsando quando toca), com clique para alternar e **Mutar todas** na grade.
- **Painéis 2x2**: as 4 contas em cartões lado a lado, sem abrir o jogo, com Pokémon ativo, HP, XP/h, lucro/h, kills, capturas, shinies, drops e botões de Iniciar/Pausar, Painel completo e Abrir jogo.
- **Sequência de lives na Twitch (`src/electron/main.mjs`)**: os pings simulados contavam minutos e pontos, mas não a sequência. Agora o Hub assiste os primeiros 15 min de cada transmissão no player real da Twitch, numa janela invisível da conta, em 160p e sem som (no máximo 2 ao mesmo tempo). A linha do canal mostra o andamento.
- **Seguir automático**: na mesma visita o Hub segue o canal se a conta ainda não segue. As duas opções ficam em Automação.
- **Pontos das lives sempre atualizados (`src/modules/live-rewards.js`, `src/headless/gui-server.mjs`)**: com a aba Lives aberta, os pontos de todos os canais são lidos a cada 20 s numa consulta leve, mesmo com o bot pausado.
- **Gestor inteligente de buffs**: barras por buff (XP, Captura, Shiny) na Twitch e no Kick mostrando o tempo guardado em relação à meta, qual buff é o próximo resgate e se o gestor está ligado.

## 1.0.5

Caixinha +50 da Twitch resgatada sozinha, sem abrir o chat, e notificações redesenhadas com a ficha do shiny capturado:

- **Caixinha +50 sem abrir o chat (`src/electron/main.mjs`)**: o clique na caixinha acontece dentro do chat popout da Twitch numa janela oculta da própria conta (sem foco, fora da barra de tarefas e sem capturar o mouse), passando na checagem anti-robô que barra o resgate pela API. O botão **Resgatar +50** da HUD resolve em 1 clique, e o chat leve visível só abre como plano B.
- **Resgate automático em segundo plano**: quando a Twitch marca a caixinha como manual, o Hub resgata sozinho, uma por vez entre as 4 contas, e espera 2 min (sem caixinha) ou 10 min (falha) antes de tentar de novo. Segue a opção de auto-resgate do baú.
- **Contador e log (`src/headless/gui-server.mjs`)**: caixinha resgatada pela HUD ou no automático entra em **Baús +50** e no log de recompensas.
- **Notificações novas (`src/electron/renderer.js`, `styles.css`)**: ícone e cor por tipo, barra de tempo que pausa com o mouse em cima, botão de fechar e rótulo de ação (**Resgatar agora**, **Abrir voto**).
- **Ficha do shiny capturado**: cartão dourado com sprite shiny animado, nível, hunt, número da Pokédex e os campos que o jogo envia do Pokémon; **Shiny no servidor** também mostra o sprite.

## 1.0.4

Captura garantida em todos os modos de economia, autorecuperação do feed de campo e avisos claros de limitações e capacidades na HUD:

- **Captura e detecção de Shiny garantidas em contas VIP no Modo Eco (`src/headless/gui-server.mjs`, `src/headless/cli-runner.mjs`)**: no modo `auto`, o Headless não ativa mais `cliente.economia: true` enquanto a captura de caídos estiver ligada, garantindo que contas VIP continuem recebendo `campo` com `sh: true` para priorizar Shinies e jogar a Bola Shiny.
- **Autorecuperação automática do feed de campo + fila AoE (`src/headless/protocol-engine.mjs`, `src/headless/gui-server.mjs`, `src/electron/webview-preload.cjs`)**: fila de múltiplos slots em combate (`recentBattleSlots`) para abates simultâneos em fallback de batalha, watchdog que reativa o feed leve automaticamente caso `campo` suma durante o combate (mantendo 0% GPU no Modo Economia visual do jogo) e re-injeção garantida no `DOMContentLoaded`.
- **Avisos de limitações ao trocar de modo + guia de capacidades (`src/electron/renderer.html`, `renderer.js`, `styles.css`, `src/headless/gui-dashboard.html`)**: banner com botão 1-clique **Restaurar captura + Shiny**, toast instantâneo ao ativar modos que limitam funções (como **Economia do servidor** sem detecção prévia de Shiny ou **Somente Ping**), aviso nas abas de conta e cartão recolhível explicando como cada modo e capacidade do Nexo PokeBot funciona.

## 1.0.3

Correção de captura automática (**Auto-Catch**) com o **Modo Economia / ULTRA Economia** do PokeIdle ativado:

- **Auto-Catch ativo no Modo Economia / ULTRA Economia do jogo (`src/electron/webview-preload.cjs`, `src/electron/renderer.js`, `src/headless/gui-server.mjs`)**: mantém o canvas local do PokeIdle 100% desligado (0% GPU) quando o jogador ativa o Modo Economia do jogo, mas preserva o feed leve de caídos do servidor sempre que "Capturar Pokémon caídos" estiver ligado, garantindo o arremesso de Pokébolas (incluindo shinies).
- **Fallback por eventos de batalha no Modo Headless (`src/headless/protocol-engine.mjs`, `src/headless/gui-server.mjs`, `src/headless/cli-runner.mjs`)**: quando `cliente.economia: true` está ativo no servidor e os frames `campo` são omitidos, o rastreador de campo passa a identificar o slot caído pelos eventos `batalha` (`ataque` + `morte`) e disparar `ball.throw` automaticamente.

## 1.0.2

Popups leves direto na HUD para **Vote & Ganhe** e **Caixinha +50 da Twitch** sem abrir navegador externo nem player de vídeo:

- **Votar direto da HUD (`Votar aqui`)**: abre uma janela compacta (`560x740`) isolada por conta (`persist:conta1..4`) direto no `IdleHub.io` já com o nick preenchido para confirmação manual em segundos; ao fechar, atualiza automaticamente a contagem de votos e diamantes (mantendo botão `↗` opcional para navegador externo).
- **Resgatar caixinha `+50` da Twitch sem vídeo (`Resgatar +50 aqui`)**: abre apenas o chat popout leve (`400x580`, zero player de vídeo) já logado na conta Twitch daquela aba para clicar manualmente na caixinha verde `+50`, atualizando o saldo ao fechar.
- **Toasts flutuantes clicáveis**: notificações de caixinha `+50` disponível e voto diário liberado abrem o popup leve correspondente com 1 clique.

## 1.0.1

Correções de estabilidade no **Gestor Inteligente de Buffs** e isolamento multi-conta das lives:

- **Isolamento completo por conta nas lives (`src/modules/live-rewards.js`, `src/headless/gui-server.mjs`)**: cada uma das 4 contas agora mantém seu próprio estado de execução (pings da Twitch, WebSockets e leitura de pontos da Kick, `guardReads`, cooldowns de resgate, cache de integridade e `dispose` individual), eliminando o bloqueio mútuo entre a Conta 1 e as Contas 2 a 4.
- **Gestor Inteligente sem starvation de XP**: quando há buffs zerados ou atrasados disponíveis no canal (ex.: Captura ou Shiny), o gestor agora reserva os pontos do canal em vez de gastar repetidamente em XP, aplica desempate LRU em empates, mantém a mesma regra no `runBonusGuard` (canais offline), estima o bônus recém-resgatado imediatamente e respeita a meta no clique manual de **Coletar das lives**.
- **Visibilidade por canal na aba Lives**: exibe logo abaixo do canal o motivo de espera (ex.: `guardando p/ CAPTURA (500 pts)` ou `próx. CAPTURA (5000 pts · 10h)`).
- **Título e versão dinâmicos no Hub**: versão lida automaticamente do `package.json` na barra superior e título da janela.

## 1.0.0

Primeiro lançamento oficial do **Nexo PokeBot** (versão 1.0), desenvolvido especificamente para o **PokeIdle (`pokeidle.io`)**, consolidando a linhagem 6.x do userscript em um hub desktop multi-contas completo:

- **Identidade Nexo PokeBot e Processo Windows**:
  - Novo ícone original multi-resolução (`16` a `256 px`) em `assets/nexo-pokebot-icon.png` e `assets/nexo-pokebot.ico`.
  - Runtime Electron e launcher renomeados para `Nexo PokeBot.exe` com metadados PE (`FileDescription`, `ProductName`, `OriginalFilename`, ícone) e AUMID `com.nexo.pokebot` corretos no Gerenciador de Tarefas, Barra de Tarefas e Bandeja do Windows.
  - Pacote Windows pronto para distribuição (`npm run package:friend` -> `release/Nexo-PokeBot-v1.0.zip`) limpo (sem sessões, cookies ou credenciais locais) anexado automaticamente à Release pelo GitHub Actions.
- **Hub Multi-Contas em Electron (`src/electron/`, `Abrir Nexo PokeBot.bat`, `npm run hub`)**:
  - Janela única para até 4 contas isoladas (`persist:conta1..4`) com navegador embutido por conta, bandeja única por nick e 3 modos de exibição (Painel + Jogo, Grade 2x2 e Só Painel Eco).
  - Extensão `/hunt for PokeIdle` ativa também na tela embutida do jogo, além do cálculo em Worker thread no modo Headless Eco (`src/headless/hunt-guide-worker.mjs`).
  - **Centro Médico integrado à troca de hunt**: botão **Centro Médico** sincronizado à mesma contagem de saída de combate do jogo (`centroLivreEm` / `trocaHuntLivreEm`) e agendamento automático da troca de hunt quando o jogador está tomando dano.
  - **Perfil configurado respeitado**: abertura de lives oficiais (Twitch/Kick), chat, painel web, extensões e links externos sempre no perfil configurado da conta (`--user-data-dir` + `--profile-directory` ou perfil isolado de lives).
  - **Notificações toast de atividade**: toasts flutuantes (com toggle na aba Atividade) para shinies, drops raros, recompensas de live, trocas de hunt e alertas de erro/sessão.
  - Botão discreto **Apoiar** no topo com popover da chave Pix do projeto (ou gold para `"gake"` no jogo).
- **Modo Ultra-Eco em 1 Processo (`src/headless/multi-daemon.mjs`, `Abrir Nexo PokeBot Eco (1 Processo).bat`, `Nexo PokeBot.exe --eco`, `npm run eco`)**: roda as 4 contas em um único processo Node sem Electron/Chromium, com painel de drops e eficiência clicáveis.
- **Motor Headless WebSocket Standalone e Dashboard Web (`headless-farm.mjs`, `src/headless/`, `src/desktop/`)**:
  - Extrator de sessão/preferências, automação via WebSocket nativo (captura em caídos, restock, passe diário, prey, reconexão/`--standby` no `4001`), dashboard web em `http://127.0.0.1:17890` e ponte 1-click **Copiar Sessão Headless** no userscript (`window.PokeBot.exportarSessaoHeadless()`).
- **Alta eficiência de memória**: roda até **4 contas + cerca de 40 lives simultâneas (Twitch e Kick) com média de ~400 MB de RAM** no Hub (vs. ~2 GB+ em apps similares com múltiplas abas/WebView2) e **~60 MB de RAM total** no Modo Ultra-Eco em 1 processo.
- **Atualização automática via GitHub Releases (`src/desktop/updater.mjs`, `Nexo PokeBot.exe --update` e botão `Atualizar` no topo)**: verifica novas Releases automaticamente, baixa com barra de progresso, aplica os arquivos novos e reinicia o app preservando 100% das sessões e configurações locais (`.pokebot-*`).
- **Monitor de Vote & Ganhe (`IdleHub.io`) em 1 clique**: acompanha `/idlehub/me` e o evento `votoCreditado` nas 4 contas com contagem regressiva, toast automático quando liberar/creditar diamantes e botão para abrir o link oficial no perfil configurado da conta.
- **Importador / Recuperador de Sessões (`Recuperar Sessoes Nexo PokeBot.bat`)**: importa em 1 clique as 4 contas já logadas (**PokeIdle + Twitch + Kick**) de **PokeIdleMulti**, **IdleDeck**, **PokeGrid**, pastas antigas do PokeBot ou Lixeira do Windows, usando DPAPI local e o runtime embutido (`ELECTRON_RUN_AS_NODE=1` + `node:sqlite`) sem exigir Node.js instalado.
- **Referências da comunidade PokeIdle**: documentação e metadados atualizados com palavras-chave de PokeIdle e referências a `soufoka/PokeGrid`, `soufoka/PokeGrid-source`, `darlanhms/pokeidleDeck`, `artbruno35/PokeIdleMulti` e `/hunt for PokeIdle`.

## 6.8.1

- Melhorias no módulo `liveRewards`:
  - Listas oficiais fallback (`DEFAULT_TWITCH_OFFICIALS` e `DEFAULT_KICK_OFFICIALS`) + consulta em lote (`checkTwitchLiveBatch`) para descobrir lives no ar mesmo se o userscript carregar após o `welcome`.
  - Janela de confirmação de 5 min (`ConfirmWithin`) por plataforma evitando resgate duplo no mesmo ciclo + backoff de 30 min em caso de recusa.
  - Guarda de Bônus (`BonusGuard`) completa em canais extras/offline com pontos parados quando o bônus está prestes a vencer.
  - WebSocket da Kick agora envia `channel_handshake`, `ping` e `tracking.user.watch.livestream` imediatamente no evento `open` e mantém heartbeat a cada 15 s.

## 6.8.0

- Novo módulo `liveRewards` (`src/modules/live-rewards.js`) e aba **Lives** no HUD para farmar pontos e resgatar recompensas de live (Twitch e Kick) sem precisar manter a aba do stream aberta:
  - Twitch leve: envia ping `minute-watched` (`spade_url`) + `HEAD` no segmento HLS, coleta o baú `+50` (`claimCommunityPoints`) e resgata o bônus escolhido (`xp`, `captura` ou `shiny`) via GQL quando estiver perto de vencer.
  - Kick leve: mantém conexão WebSocket de espectador (`channel_handshake`, `ping` e `tracking.user.watch.livestream`) e resgata a recompensa via REST quando a guarda vencer.
  - Captura automática de cookies via `GM_cookie` (quando autorizado no Tampermonkey) ou tokens colados no HUD, além de leitura automática de canais ao vivo do WebSocket/modal do jogo.

## 6.7.0

- Seleção real de pokébola nos caídos (`#caidos-bolas` além de `#auto-ball-opts`), priorização de corpos prestes a expirar (`.acabando`) e fallback de leitura de bolas via `#caidos-bolas`.
- Configurações editáveis e persistentes no HUD (aba Módulos): Bola Normal, Bola Shiny, Nível para Ultra Ball, Alvo de Bolas, Alvo de Poções e Reserva de Gold.
- Novo módulo Auto-Prey (`src/modules/prey.js`): gira a roleta grátis do dia e seleciona o Pokémon adequado conforme hunt atual, fila ou nível.
- Auto-Loot de Boss atualizado para `#recompensa` (`#rc-todos` / `#rc-ok`) e Arena Mística (`#recompensa.rc-mistico` / `.mst-bola`), além de guardião no Restock para manter `#auto-revive`, `#auto-potion` e `#auto-voltar-hunt` ligados.

## 6.6.0

- Auto-Evoluir só confirma quando os requisitos (nível e pedra) estão ✓; desligado por padrão e sem trava de HP (Fase 0).
- Fase 2: todas as automações viraram módulos ES em `src/modules/` (agendador central, contrato de módulo, funções puras e `selectors.js`), com ESLint e 200+ testes; o `dist` agora é empacotado com esbuild. Comportamento mantido; os períodos passam a rodar no laço do agendador (100 ms de resolução).

## 6.5.0

- Projeto reorganizado em `src/` com build e testes; ficha copiada pelo botão nativo "Copiar p/ ChatGPT"; fila /hunt manual sem reload.

## 6.4.0

- Fila /hunt manual, copiar ficha para o Hub, auto-evoluir com trava de HP e aba Geral mais limpa.

## 6.3.0

- Versão base anterior ao projeto (arquivo único, hoje em `legacy/pokebot-v6.3.js`).

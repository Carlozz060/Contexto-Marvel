# Contexto Marvel (com salas online)

Jogo com 3 modos: sozinho, 2–4 jogadores no mesmo aparelho e **online (cada um no seu celular)**, com sala por código/link.

## Rodar no seu computador
1. Instale o Node.js 18 ou mais novo.
2. Na pasta do projeto: `node server.js`
3. Abra http://localhost:3000

(Não precisa de `npm install`: o servidor não usa bibliotecas externas.)

## Colocar no ar (grátis) — exemplo com o Render
1. Crie uma conta no GitHub e um repositório novo; envie esta pasta inteira (`server.js`, `package.json`, `public/`).
2. Crie uma conta em https://render.com → **New → Web Service** → escolha o repositório.
3. Configure: Runtime **Node**, Build Command vazio (ou `npm install`), Start Command `npm start`, plano **Free**.
4. Quando terminar, o Render dá um endereço (algo como `https://contexto-marvel.onrender.com`). É só mandar para os amigos.

Funciona igual em Railway, Fly.io, Glitch ou Replit: basta rodar `node server.js` (o servidor usa a porta da variável `PORT`).

## Observações
- No plano grátis do Render o servidor "dorme" após alguns minutos sem uso, e a primeira abertura pode levar ~30 s. As salas ficam na memória: se o servidor reiniciar, elas somem.
- O personagem secreto é enviado ao navegador de cada jogador (as notas são calculadas lá). É suficiente para jogar entre amigos, mas quem abrir as ferramentas do navegador consegue espiar.
- Para ter um endereço próprio (ex.: contextomarvel.com), registre o domínio e aponte para o serviço nas configurações do Render.
- Marvel e os nomes dos personagens são marcas registradas. Para uso entre amigos não há problema, mas evite monetizar.

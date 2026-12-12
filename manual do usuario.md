# Manual do Usuário — Iatris Clínica

Guia completo de operação do sistema **Iatris Clínica**, desde o primeiro acesso e preparação do banco de dados até a configuração de unidades, profissionais, perfis de acesso (LGPD), agenda multiprofissional, prontuário longitudinal, avaliações (CBDF), evoluções clínicas e controle financeiro operacional.

---

## Sumário

1. [Visão Geral e Pré-requisitos Técnicos (Supabase / SQL)](#1-visão-geral-e-pré-requisitos-técnicos-supabase--sql)
2. [Acesso ao Sistema, Criação de Conta e Troca de Senha](#2-acesso-ao-sistema-criação-de-conta-e-troca-de-senha)
3. [Inicialização da Clínica e Ordem Obrigatória de Cadastros](#3-inicialização-da-clínica-e-ordem-obrigatória-de-cadastros)
4. [Perfis de Acesso, Permissões e Regras de Sigilo (LGPD)](#4-perfis-de-acesso-permissões-e-regras-de-sigilo-lgpd)
5. [Configurações Administrativas (`/configuracoes`)](#5-configurações-administrativas-configuracoes)
6. [Visão Geral e Tarefas (`/dashboard`)](#6-visão-geral-e-tarefas-dashboard)
7. [Agenda Multiprofissional (`/agenda`)](#7-agenda-multiprofissional-agenda)
8. [Pacientes e Prontuário Longitudinal (`/pacientes`)](#8-pacientes-e-prontuário-longitudinal-pacientes)
9. [Avaliações Fisioterapêuticas e CBDF (`/avaliacoes`)](#9-avaliações-fisioterapêuticas-e-cbdf-avaliacoes)
10. [Atendimentos, Evoluções Clínicas e Prontuário Oficial (`/evolucoes`)](#10-atendimentos-evoluções-clínicas-e-prontuário-oficial-evolucoes)
11. [Financeiro Operacional (`/financeiro`)](#11-financeiro-operacional-financeiro)
12. [Dúvidas Frequentes e Boas Práticas](#12-dúvidas-frequentes-e-boas-práticas)

---

## 1. Visão Geral e Pré-requisitos Técnicos (Supabase / SQL)

O **Iatris Clínica** organiza o fluxo clínico e administrativo em **7 módulos principais** no menu lateral:

- **Visão Geral** (`/dashboard`)
- **Agenda** (`/agenda`)
- **Pacientes** (`/pacientes`)
- **Avaliações** (`/avaliacoes`)
- **Evoluções** (`/evolucoes`)
- **Financeiro** (`/financeiro`)
- **Configurações** (`/configuracoes`)

### Preparação do Banco de Dados (Primeiro Ambiente)

Caso o ambiente esteja sendo implantado pela primeira vez em um projeto Supabase novo, execute os scripts do arquivo `sql.md` no **SQL Editor** do Supabase **na ordem numérica das seções (1 a 11)**:

| Seção no `sql.md` | O que habilita no sistema |
| :--- | :--- |
| **Seção 1** | Planos (`Free`, `Inicial`, `Pro`, `On Demand`) e assinaturas de usuário. |
| **Seção 2** | Tabela `todos` (lista de afazeres em **Visão Geral**). |
| **Seção 3** | Estrutura base da Agenda Multiprofissional (organizações, unidades, profissionais, agendas, bloqueios e agendamentos). |
| **Seção 4** | *(Opcional)* Massa de dados de exemplo para testes. |
| **Seção 5** | Cadastro administrativo de usuários, vínculo automático por e-mail, conselho profissional e telefone. |
| **Seção 6** | Suporte a multiclínica, múltiplas unidades por profissional e redefinição direta de senha sem envio de e-mail. |
| **Seção 7** | Gestão única de pacientes (unicidade de CPF, cadastro sem CPF, auditoria) e prontuário longitudinal imutável + notas corretivas. |
| **Seção 8** | Modelos homologados de avaliação, versionamento estrutural, CBDF, sigilo e auditoria LGPD. |
| **Seção 9** | Evoluções clínicas diárias, fila automática de pendências, notas de retificação e exportação oficial. |
| **Seção 10** | Controle Financeiro Operacional, pacotes, convênios, RBAC financeiro (LGPD) e automação **"Emitir Nota"**. |
| **Seção 11** | Duração específica por especialidade/unidade, **Tipos de Atendimento** em Configurações e preços por modalidade de pagamento no Financeiro. |

> **Dica:** Sempre que alguma tabela ou coluna nova estiver pendente, as próprias telas de **Configurações**, **Pacientes**, **Avaliações**, **Evoluções** ou **Financeiro** exibem um banner amarelo com o botão **Copiar SQL** da seção correspondente.

---

## 2. Acesso ao Sistema, Criação de Conta e Troca de Senha

O acesso é feito pela tela `/login`, que possui três abas principais:

### 2.1. Entrar
1. Informe o **E-mail** e a **Senha** cadastrados.
2. Clique em **Entrar**.
3. Se o seu e-mail já foi pré-cadastrado pelo administrador de uma clínica em **Configurações → Usuários**, o vínculo com a clínica é ativado automaticamente no login.

### 2.2. Criar conta (Novo Proprietário / Autônomo)
1. Na tela de login, selecione a aba **Criar conta**.
2. Preencha:
   - **Nome ou clínica** *(opcional)*;
   - **E-mail**;
   - **Senha** (mínimo de 6 caracteres).
3. Escolha o **Plano inicial**:
   - **Free**: até `1` profissional ativo e `5` pacientes cadastrados;
   - **Inicial**: até `3` profissionais e `15` pacientes;
   - **Pro**: até `5` profissionais e `50` pacientes;
   - **On Demand**: capacidade sob medida (sem limite fixo).
4. Clique em criar conta e faça o acesso.

### 2.3. Esqueci minha senha / Redefinição direta
1. Na tela de login, clique em **Esqueci minha senha** (aba **Definir nova senha**).
2. Informe seu **E-mail** e defina diretamente a **Nova senha** (mínimo de 6 caracteres).
3. O sistema atualiza e confirma a conta diretamente no banco de dados (útil quando não há servidor de e-mail SMTP configurado).

### 2.4. Trocar de clínica ativa (Multiclínica)
- Se você participa de mais de uma organização/clínica, o seletor **Clínica ativa** aparece no cabeçalho superior.
- Ao trocar a clínica no seletor, todos os módulos (**Agenda**, **Pacientes**, **Avaliações**, **Evoluções**, **Financeiro** e **Configurações**) atualizam imediatamente com isolamento total de dados (`ID_Organization`).
- Para sair da conta, clique em **Sair da conta** na barra lateral ou superior.

---

## 3. Inicialização da Clínica e Ordem Obrigatória de Cadastros

Ao entrar pela primeira vez sem pertencer a nenhuma clínica, o sistema exibe a tela **Inicializar estrutura da clínica**.

### Passo 0 — Inicializar a clínica
1. Informe o **Nome da clínica** (ex.: `Clínica Vida & Movimento`).
2. Escolha uma das opções:
   - **Inicializar clínica vazia** *(recomendado para uso real em produção)*: cria a clínica e a unidade principal (`Unidade Matriz`) sem dados fictícios;
   - **Inicializar com equipe e horários de exemplo**: cria dados de demonstração para explorar o sistema.
3. Quem inicializa a clínica torna-se automaticamente o **Proprietário / Administrador da clínica (`admin`)**.

---

### Ordem Obrigatória Recomendada de Cadastros

Para que **Agenda**, **Atendimentos** e **Financeiro** funcionem sem bloqueios nem retrabalho, siga exatamente esta sequência em **Configurações** (`/configuracoes`) e **Financeiro** (`/financeiro`):

```text
1. Unidades (ex.: Unidade Matriz, Filial B)
        ↓
2. Profissionais com Agenda + Especialidades + Unidades + Tempo Padrão por Unidade
        ↓
3. Usuários e Perfis de Acesso (Recepção, Financeiro, Gestores, Profissionais)
        ↓
4. Tipos de Atendimento (Avaliação Tipo A, Tipo B, Sessão Pilates, etc.)
        ↓
5. Financeiro → Formas de Pagamento, Convênios e Valores por Modalidade
```

#### Por que essa ordem é obrigatória?
- **Unidades antes de Profissionais:** ao cadastrar um profissional, você define em quais unidades ele atende e qual é o tempo padrão de cada especialidade em cada unidade.
- **Profissional com Agenda antes de Tipos de Atendimento:** a aba **Tipos de Atendimento** em Configurações só é liberada após existir pelo menos **um profissional com agenda ativa** cadastrada.
- **Tipos de Atendimento antes da Tabela de Preços do Financeiro:** o Financeiro **não duplica** o cadastro de serviços — ele lista automaticamente os Tipos de Atendimento criados em Configurações para que você defina o valor padrão e os valores diferenciados por modalidade de pagamento (Pix, Débito, Crédito, Dinheiro, etc.).

---

## 4. Perfis de Acesso, Permissões e Regras de Sigilo (LGPD)

O sistema utiliza controle estrito de acesso baseado em perfil (**RBAC**), garantindo separação entre área administrativa/financeira e dados clínicos sensíveis conforme a **LGPD** e conselhos de classe.

### 4.1. Tabela Comparativa dos 6 Perfis do Sistema

| Perfil | Código | O que pode fazer | Restrições e Regras LGPD |
| :--- | :--- | :--- | :--- |
| **Administrador da clínica** | `admin` | Acesso total: cria/edita usuários, unidades, profissionais, tipos de atendimento, plano da clínica, todas as agendas e financeiro completo. | Acesso clínico completo apenas se também atuar clinicamente; todas as consultas e ações ficam gravadas em auditoria (`AuditEvent`). |
| **Gestor da unidade** | `unit_manager` | Gerencia profissionais, bloqueios, usuários e financeiro **da sua unidade vinculada**. | **Não** cria nem remove outros Administradores (`admin`) e respeita os limites da unidade. |
| **Recepção** | `reception` | Opera agendamentos (criar, confirmar, encaixar, cancelar, alterar status), cadastra/pesquisa pacientes, cria registros administrativos e lança/baixa cobranças no Financeiro. | **Bloqueado de dados clínicos (LGPD):** não visualiza nem edita avaliações clínicas, evoluções diárias ou anotações clínicas do prontuário. |
| **Financeiro** | `financial` | Acesso completo ao módulo **Financeiro**: cobranças, pacotes, baixas, estornos, formas de pagamento, convênios, tabela de preços e auditoria financeira. | **Bloqueado de dados clínicos (LGPD):** não possui acesso a anotações clínicas, avaliações fisioterapêuticas ou evoluções dos pacientes. |
| **Profissional** | `professional` | Acessa e gerencia a própria agenda clínica, disponibilidade, bloqueios, pacientes, avaliações (CBDF), evoluções diárias e adequação dos valores das suas consultas no Financeiro. | Não altera nem assina evoluções/rascunhos de outros profissionais; em prontuários compartilhados, seções/notas restritas ao autor permanecem ocultas para terceiros. |
| **Gestor delegado** | `delegated_manager` | Atua somente nas agendas individuais que foram **delegadas explicitamente ao seu e-mail**. | Permissões granulares por agenda: visualizar, gerenciar agendamentos, gerenciar disponibilidade e gerenciar bloqueios. |

### 4.2. Como definir ou alterar perfis em **Configurações → Usuários**

1. Acesse **Configurações** no menu lateral e mantenha a aba **Usuários** selecionada.
2. Clique em **Cadastrar usuário** (ou em **Editar** na linha de um usuário existente).
3. Preencha **Nome completo**, **E-mail** e **Telefone** *(opcional)*.
4. Em **Perfil de acesso**, selecione um dos 6 perfis descritos acima.
5. Se o perfil for **Gestor da unidade** (ou se o colaborador atuar em uma unidade principal), vincule a **Unidade**.
6. **Senha:**
   - Você pode informar uma senha inicial para liberar o acesso imediato; **ou**
   - Deixar em **pré-cadastro sem senha** — o usuário aparecerá com status **Aguardando acesso** e será vinculado automaticamente assim que criar conta ou entrar usando exatamente o mesmo e-mail.
7. **Usuário que também atende pacientes?**
   - Marque a opção **Também cadastrar como profissional com agenda própria** para já definir especialidades, unidades e tempo padrão no mesmo momento (ou cadastre depois pela aba **Profissionais**).

---

## 5. Configurações Administrativas (`/configuracoes`)

A tela de **Configurações** é dividida em **5 abas** para administradores/gestores (demais perfis visualizam apenas **Clínica e plano**):

### 5.1. Aba **Unidades**
1. Clique em **Nova unidade**.
2. Informe **Nome da unidade** (ex.: `Unidade Matriz`, `Filial B`), **Endereço**, **Telefone** e **Fuso horário**.
3. Você pode editar, ativar/desativar ou excluir unidades secundárias.

### 5.2. Aba **Profissionais**
Ao clicar em **Novo profissional** (ou **Editar**):
1. Informe **Nome**, **E-mail**, **Telefone**, **Registro no conselho** (ex.: `CREFITO-3/123456-F`) e a **Cor identificadora na grade**.
   - Se desejar criar já o acesso ao sistema junto com o profissional, informe senha e perfil ou vincule a um usuário já existente.
2. Em **Especialidades atendidas**:
   - Marque uma ou mais especialidades (ex.: `Fisioterapia`, `Pilates`, `Estética`, `Nutrição`, `Psicologia`) ou crie uma nova no campo **Adicionar nova especialidade** + **Incluir**.
3. Em **Unidades de atendimento e tempo padrão** (exibido dentro de cada especialidade marcada):
   - Selecione em quais unidades o profissional atende **aquela especialidade** e ajuste o campo **Padrão (min)** para cada unidade.
   - *Exemplo prático:* O mesmo profissional pode atender **Pilates** com padrão de **50 min** na **Unidade Matriz** e **30 min** na **Filial B**, enquanto atende **Fisioterapia** com padrão de **45 min**.
4. Ao salvar, o sistema cria automaticamente a **agenda independente** do profissional e uma grade padrão de disponibilidade (segunda a sexta, `08:00–18:00`, intervalo `12:00–13:00`), que pode ser ajustada depois em **Agenda → Programação**.

### 5.3. Aba **Usuários**
- Lista todos os membros da clínica com filtros por nome/e-mail e por perfil.
- Permite **Editar**, **Ativar/Desativar** ou **Remover usuário da clínica**.

### 5.4. Aba **Tipos de Atendimento**
Disponível assim que houver **ao menos um profissional com agenda ativa**:
1. Clique em **Novo tipo de atendimento**.
2. Preencha:
   - **Nome do atendimento** (ex.: `Avaliação Tipo A`, `Avaliação Tipo B`, `Sessão Pilates`);
   - **Especialidade** (opcional — ou `Todas / Geral`);
   - **Duração (minutos)** (entre `10` e `240` min, com atalhos rápidos `15m`, `30m`, `50m`, `60m`);
   - **Unidade** (opcional — `Todas as unidades` ou específica);
   - **Profissional** (opcional — `Todos os profissionais` ou específico);
   - **Cobrança padrão**: `Particular (Sessão Avulsa)`, `Particular (Pacote)` (informando a quantidade de sessões) ou `Convênio`.
3. Clique em **Criar tipo de atendimento**.
   - O item passa a aparecer imediatamente na criação de agendamentos da **Agenda** (calculando automaticamente o horário de término pela duração) e na tabela de preços do **Financeiro**.

### 5.5. Aba **Clínica e plano**
- **Dados gerais da clínica**: altere nome e fuso horário padrão.
- **Criar nova clínica**: crie outra organização clínica independente vinculada ao mesmo usuário (útil para donos de múltiplas clínicas/CNPJs distintos).
- **Plano de assinatura**: visualize ou altere o plano (`Free`, `Inicial`, `Pro`, `On Demand`) e acompanhe o consumo de profissionais e pacientes.

---

## 6. Visão Geral e Tarefas (`/dashboard`)

A página **Visão Geral** centraliza:
- Resumo rápido da conta e do plano ativo;
- **Lista de Afazeres (Todos)** da clínica/usuário para acompanhamento operacional diário;
- **Lembretes automáticos de Nota Fiscal**: sempre que no módulo Financeiro alguém marcar a caixa **"Emitir Nota"** em uma cobrança ou recebimento, uma tarefa é criada automaticamente nesta lista com referência à nota pendente.

---

## 7. Agenda Multiprofissional (`/agenda`)

A **Agenda** consolida todas as agendas individuais sem duplicar registros, com suporte a filtros, arrastar-e-soltar, encaixes, recorrência e bloqueios.

### 7.1. Modos de Visualização e Filtros
- **Abas de visualização:** `Dia` | `Semana` (`Por Dia` ou `Por Profissional`) | `Mês` | `Lista` | `Programação`.
- **Escopo:** `Visão Geral` (toda a equipe filtrada) ou `Individual` (um profissional específico).
- **Cores dos cartões:** alterne entre `Cores: Profissional`, `Cores: Especialidade` ou `Cores: Situação`.
- **Filtros rápidos:** Situação, Profissional, Especialidade, Unidade, busca por Paciente e opção **Incluir sábado**.

### 7.2. Criar e Gerenciar Agendamentos
1. Clique em **Novo agendamento** ou clique diretamente em qualquer horário livre na grade.
2. Selecione o **Profissional/Agenda**, o **Paciente** (ou use o cadastro rápido de paciente dentro do próprio modal), o **Tipo de Atendimento** (que já preenche especialidade e duração) e ajuste data/horário.
3. Recursos disponíveis no modal:
   - **Encaixe (`is_fit_in`)**: permite agendar em horário sobreposto quando autorizado;
   - **Recorrência semanal**: defina o número de semanas para criar uma série recorrente de sessões de uma só vez;
   - **Observações administrativas**: visíveis à recepção e equipe sem expor dados clínicos sigilosos.
4. **Reagendamento rápido:** arraste um cartão de atendimento na grade para outro horário/dia e confirme o reagendamento (o sistema valida conflitos e bloqueios automaticamente).

### 7.3. Situações do Agendamento e Integração Automática
Os atendimentos utilizam os seguintes status operacionais:
- **Pendente** / **Aguardando confirmação** / **Confirmado**
- **Aguardando atendimento** (paciente chegou na recepção)
- **Em atendimento**
- **Realizado** *(Status-chave)*
- **Cancelado** / **Faltou**

> **Automação ao marcar como `Realizado`:**
> 1. Gera automaticamente uma **pendência de evolução clínica** na aba **Evoluções → Fila de Pendências** para o profissional responsável;
> 2. Se não houver cobrança aberta associada, passa a aparecer como sessão realizada disponível para baixa/faturamento no **Financeiro**.

### 7.4. Bloqueios e Programação (Disponibilidade e Delegação)
- **Botão Bloquear:** crie bloqueios pontuais ou recorrentes (ex.: *Clínica fechada*, *Intervalo de almoço*, *Reunião de equipe*, *Férias / Ausência*) para toda a clínica ou para uma agenda específica. Faixas bloqueadas aparecem hachuradas na grade.
- **Aba Programação:**
  - Configure os dias da semana ativos, horário inicial/final e intervalo de almoço de cada agenda;
  - Em **Gestores delegados**, adicione o e-mail de um colaborador e marque exatamente quais permissões ele terá naquela agenda (`Visualizar`, `Agendar`, `Disponibilidade`, `Bloqueios`);
  - Consulte a trilha de auditoria de alterações da agenda.

---

## 8. Pacientes e Prontuário Longitudinal (`/pacientes`)

### 8.1. Cadastro Único e Prevenção de Duplicidade (US02.1)
1. Acesse **Pacientes** e clique em **Novo paciente**.
2. Preencha os dados de identificação:
   - **Nome completo** e **Nome social** *(opcional)*;
   - **Situação operacional**:
     - `Em Avaliação`
     - `Em Tratamento`
     - `Em Acompanhamento`
     - `Alta`
     - `Inativo`
     - `Desistência/Abandono`
   - **CPF**: validado automaticamente. Se já existir outro paciente com o mesmo CPF na mesma clínica, o sistema exibe um **Alerta de duplicidade** com link direto para **Abrir prontuário existente** e impede cadastro duplicado.
   - **Paciente sem CPF**: marque a opção **Paciente sem CPF** para utilizar **Documento alternativo** (`RG`, `CNS`, `Certidão de Nascimento`, `Passaporte`, `RNM / RNE`) e/ou preencher os dados do **Responsável legal** (nome, vínculo, telefone e CPF do responsável).
3. Informe **Contatos** (telefone principal, secundário, e-mail), **Endereço** e **Contato de emergência** (nome, relação e telefone).
4. **Auditoria cadastral automática:** toda edição posterior no cadastro de um paciente grava o histórico completo do campo alterado (valor anterior → novo valor, usuário, data/hora e justificativa opcional).

### 8.2. Prontuário Longitudinal e Imutabilidade (US02.2)
Ao clicar no nome do paciente ou em **Prontuário**, você acessa:
- **Prontuário longitudinal**: linha do tempo cronológica categorizada claramente em:
  1. **Registros Clínicos** *(avaliações, anamneses, evoluções, plano terapêutico, relatório de alta)*;
  2. **Registros Administrativos** *(contatos, admissão, alterações cadastrais, mudanças de situação, ocorrências)*;
  3. **Documentos Anexados** *(laudos, exames/imagens, encaminhamentos, termos/consentimentos — via link seguro ou arquivo PDF/imagem/texto até ~2 MB)*.
- **Regra de Imutabilidade:**
  - Registros salvos como **Rascunho** podem ser editados ou excluídos apenas pelo autor;
  - Registros clínicos **Concluídos** ficam bloqueados para edição ou exclusão definitiva no banco de dados;
  - Para corrigir ou complementar um registro clínico já concluído, clique em **Adicionar nota corretiva**: a nota fica vinculada ao registro original preservando integralmente o texto original, autor, data/hora e justificativa da correção.
- **Outras abas do detalhe do paciente:** **Dados cadastrais**, **Histórico de alterações (Auditoria)** e **Agendamentos** do paciente.
- **Sigilo LGPD:** perfis **Recepção** e **Financeiro** acessam dados cadastrais, agenda e registros administrativos, enquanto registros, avaliações e evoluções clínicas permanecem ocultos.

---

## 9. Avaliações Fisioterapêuticas e CBDF (`/avaliacoes`)

O módulo de **Avaliações** garante fidelidade estrutural aos formulários homologados, versionamento controlado e rastreabilidade LGPD.

### 9.1. Modelos Homologados Disponíveis
- **Avaliação Fisioterapêutica Geral**
- **Avaliação Traumato-Ortopédica**
- **Avaliação Neurofuncional**
- **Avaliação Postural e Biomecânica**
- **Avaliação Clínica para Pilates**
- **Avaliação Geriátrica / Gerontológica**

### 9.2. Preenchimento, Rascunho e Conclusão (US03.1)
1. Clique em **Nova avaliação** (ou vá à aba **Modelos e Versões** e clique em **Aplicar**).
2. Selecione o **Paciente** e o **Modelo de Avaliação Homologado**.
3. Preencha as seções clínicas preservando escalas (como **EVA** `0–10` e **Força Muscular MRC** `0–5`) e campos específicos do modelo.
4. Informe separadamente:
   - **Diagnóstico Fisioterapêutico** (`functional_diagnosis`);
   - **Codificação CBDF** (`cbdf_code` + descrição, selecionando no catálogo CBDF);
   - **Código de Procedimento / Cobrança** (ex.: `TUSS / RNPF`), mantendo o diagnóstico funcional separado do código de faturamento;
   - **Registro no conselho** (ex.: `CREFITO`).
5. Escolha entre:
   - **Salvar rascunho**: fica editável **apenas pelo autor** até ser finalizado;
   - **Concluir e assinar**: exige o preenchimento de todos os campos obrigatórios configurados na versão do modelo e torna a avaliação **100% imutável**.

### 9.3. Versionamento de Modelos e Governança LGPD (US03.2)
- Na aba **Modelos e Versões**, clique em **Versões** para consultar o histórico estrutural ou publicar uma **nova versão** do formulário (`v2`, `v3`...) com registro de changelog. Avaliações antigas permanecem vinculadas exatamente à versão com que foram respondidas, sem perda nem distorção histórica.
- Em avaliações concluídas, utilize:
  - **Compartilhar resumo LGPD**: gera e copia um resumo minimizado sem expor seções marcadas como sigilosas (`is_restricted_to_author`), registrando evento `SHARE_SUMMARY`;
  - **Exportar PDF**: abre a impressão registrando evento `EXPORT_PDF`;
  - **Prontuário Oficial**: gera o dossiê completo normatizado.
- A aba **Auditoria LGPD** registra de forma imutável cada ação (`OPEN_DRAFT`, `VIEW_EVALUATION`, `FINALIZE_EVALUATION`, `EXPORT_PDF`, `SHARE_SUMMARY`, `DENIED_RESTRICTED_ACCESS`) com usuário, organização, `Timestamp_UTC` e `IP_Origem`.

---

## 10. Atendimentos, Evoluções Clínicas e Prontuário Oficial (`/evolucoes`)

### 10.1. Fila Automática de Pendências (US04.2)
1. Sempre que um agendamento na **Agenda** recebe o status **Realizado**, o sistema cria automaticamente um item na aba **Fila de Pendências** em **Evoluções**.
2. Profissionais visualizam sua própria fila; administradores podem alternar entre **Minha Fila Individual** e **Painel Geral da Clínica** (filtrando por profissional).
3. Clique em **Registrar evolução** (ou **Continuar rascunho**) na sessão desejada.
   - *Regra de autoria:* somente o profissional responsável pelo atendimento (ou autor) pode redigir, salvar ou concluir aquela evolução (**Exclusivo ao autor**).

### 10.2. Preenchimento, Sigilo Compartimentalizado e Retificação (US04.1)
1. No formulário da evolução vinculada ao atendimento (`Encounter`), registre:
   - **Nota clínica compartilhada (`SharedClinicalNote`)**: conduta e evolução visível à equipe clínica autorizada;
   - **Procedimentos realizados**, **Resposta do paciente**, **EVA antes / EVA depois** (`0–10`), **Nível de adesão** e **Plano para próxima sessão**;
   - **Registro clínico restrito (Sigilo estrito LGPD)**: anotações sigilosas visíveis apenas ao autor (ou categoria selecionada: *Autor*, *Fisioterapia*, *Psicologia*, *Nutrição*, *Sigilo Estrito LGPD*);
   - **Número no conselho** (ex.: CREFITO).
2. Ao clicar em **Concluir e assinar**:
   - Grava automaticamente identidade do usuário, conselho, timestamp em UTC e IP de origem;
   - Dá baixa automática na pendência da fila;
   - Bloqueia o texto original de forma **imutável**.
3. Caso precise corrigir uma evolução já assinada, abra a evolução e clique em adicionar **Nota de Retificação**, informando justificativa e conteúdo retificado — o registro original permanece preservado com a retificação anexada.

### 10.3. Exportação do Prontuário Oficial
- Disponível em **Pacientes → Prontuário Oficial**, **Avaliações** e **Evoluções → Exportar Prontuário Oficial**.
- Permite incluir seletivamente **Agendamentos**, **Avaliações (CBDF)** e **Evoluções (com retificações)** e exportar/imprimir em visualização oficial ou baixar em **JSON (Portabilidade LGPD)**, gravando evento de auditoria.

---

## 11. Financeiro Operacional (`/financeiro`)

O módulo financeiro foi desenhado para o controle prático do dia a dia da clínica, obedecendo a três premissas fundamentais:
1. **Separação de domínios:** 100% isolado da assinatura do SaaS (gerenciada em *Configurações → Clínica e plano*);
2. **Independência clínica:** inadimplência ou pendência financeira **nunca bloqueia** agendamentos nem evoluções clínicas;
3. **Privacidade LGPD:** os perfis **Financeiro** e **Recepção** operam cobranças e recebimentos sem acessar nenhum dado clínico.

### 11.1. Aba **Tabelas, Convênios e Pagamentos** (Configuração Inicial do Financeiro)
1. **Formas de Pagamento Aceitas pela Clínica:**
   - Selecione quais modalidades ficam habilitadas nas baixas: `Pix`, `Crédito`, `Débito`, `Dinheiro`, `Transferência` e `Boleto`;
   - Opcionalmente, marque **Marcar "Emitir Nota" por padrão em novos lançamentos e baixas**.
2. **Convênios / Planos de Saúde:**
   - Cadastre o **Nome do convênio**, **Código ANS** *(opcional)*, **Valor padrão da guia (R$)** e **Copagamento (R$)**.
3. **Valores por Tipo de Atendimento:**
   - Esta lista puxa automaticamente todos os **Tipos de Atendimento** criados em **Configurações**;
   - Clique em **Definir valores** ou **Adequar valores** em cada tipo para informar:
     - **Origem de cobrança**: `Particular Avulsa`, `Pacote de Sessões` (quantidade de sessões) ou `Convênio`;
     - **Valor base padrão (R$)**;
     - **Valor específico por modalidade de pagamento** *(opcional)* — por exemplo: `R$ 50,00` no **Pix**, **Débito** ou **Transferência**, e `R$ 55,00` no **Crédito** (campos deixados em branco usam o valor base padrão).
   - Use **+ Variação** quando o mesmo Tipo de Atendimento tiver outra tabela (ex.: mesmo serviço com preço particular e preço por um convênio específico).

### 11.2. Aba **Pendências e Realizadas** e **Cobranças e Pacotes**
- **Lançamento manual (+ Nova cobrança / pacote):** crie cobranças vinculadas ao paciente, profissional, tipo de atendimento ou sessão da agenda, escolhendo origem (`Particular Avulsa`, `Pacote` ou `Convênio` com código da guia) e descontos.
- **Filtros:** recorte superior de período (`Hoje`, `Semana`, `Mês`, `Tudo`), busca textual, Paciente, Profissional, Origem/Convênio, intervalo de datas e status (`Pendentes`, `Parciais`, `Pagas`, `Canceladas`).
- **Dar baixa (Recebimento):**
  - Clique em **Dar baixa** na cobrança aberta;
  - Escolha a **Forma de pagamento** (se houver preço configurado para aquela modalidade na tabela, o valor pode ser ajustado conforme a tabela);
  - Registre pagamento **total ou parcial** (a cobrança passa para status `Parcial` até quitar o saldo aberto).
- **Ajustar, Cancelar e Estornar:**
  - Use **Ajustar** para alterar valor previsto ou conceder desconto com justificativa;
  - Expanda a seta (`v`) à esquerda do paciente para ver o histórico de recebimentos, **Cancelar cobrança** (quando não há valor pago) ou **Estornar** um pagamento confirmado informando o motivo obrigatório.

### 11.3. Automação **"Emitir Nota"**
- Marque a caixa **Emitir Nota** diretamente na linha da cobrança (ou no ato da baixa);
- O sistema sinaliza a pendência fiscal no contador do topo e cria **automaticamente** uma tarefa vinculada na lista de afazeres (**Todo**) em **Visão Geral** (`/dashboard`);
- Quando a nota fiscal for emitida no seu emissor externo, clique no selo **Marcar emitida** para concluir o controle.

### 11.4. Aba **Auditoria Financeira**
- Mantém trilha imutável de todos os lançamentos, ajustes de valores, descontos, baixas, estornos, cancelamentos, sinalizações de nota fiscal e alterações de tabela/convênio com data/hora UTC, usuário responsável, IP e justificativa.

---

## 12. Dúvidas Frequentes e Boas Práticas

1. **A aba `Tipos de Atendimento` em Configurações pede para cadastrar um profissional antes. Por quê?**
   - Para garantir consistência entre especialidades, unidades e agendas, o sistema libera a criação de Tipos de Atendimento após existir pelo menos um profissional com agenda ativa cadastrada em **Configurações → Profissionais**.

2. **Um profissional atende a mesma especialidade com tempos diferentes em duas unidades. Onde configuro isso?**
   - Em **Configurações → Profissionais → Editar (ou Novo profissional)**, marque a especialidade em **Especialidades atendidas**. Logo abaixo dela, aparecerá **Unidades de atendimento e tempo padrão**: marque cada unidade e escolha os minutos específicos de cada uma (ex.: *Pilates — Unidade Matriz: 50 min / Filial B: 30 min*).

3. **Cadastrei um usuário novo sem senha e ele aparece como `Aguardando acesso`. O que ele precisa fazer?**
   - Basta o colaborador acessar `/login`, abrir **Criar conta** usando **exatamente o mesmo e-mail** cadastrado em *Configurações → Usuários* e definir sua senha. O vínculo à clínica e ao perfil escolhido acontece automaticamente.

4. **A Recepção ou o Financeiro conseguem ver evoluções ou avaliações clínicas?**
   - **Não.** Por conformidade com a LGPD, esses perfis veem apenas cadastro básico, agenda, registros administrativos e lançamentos financeiros. Toda tentativa restrita ou consulta clínica é auditada.

5. **Posso apagar uma evolução ou avaliação concluída que foi preenchida com um erro?**
   - **Não.** Registros clínicos concluídos são imutáveis para preservar a integridade ética e legal do prontuário. Utilize **Adicionar nota corretiva** (no Prontuário Longitudinal) ou **Nota de Retificação** (na Evolução Diária), mantendo o texto original intacto com justificativa e autoria.

const $ = (id) => document.getElementById(id);
const screens = ['homeScreen','settingsScreen','quizScreen','resultScreen'];
const STORAGE_KEY = 'examprep_disciplines_v1';
let disciplines = [];
let activeDiscipline = null;
let questionCount = 'all';
let secondsPerQuestion = 0;
let quizQuestions = [];
let currentIndex = 0;
let correct = 0, wrong = 0, skipped = 0;
let answered = false;
let timerId = null;
let remaining = 0;
let startedAt = 0;
let elapsedSeconds = 0;
const letters = ['А','Б','В','Г','Д'];

function builtInDiscipline(){
  return {id:'fire-safety',name:'Пожарная безопасность',icon:'🔥',questions:window.QUESTION_BANK.map(q=>({...q,answers:q.answers.map(a=>({...a}))})),builtIn:true};
}
function loadDisciplines(){
  try {
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');
    if(Array.isArray(saved)) disciplines=[builtInDiscipline(),...saved.filter(d=>d&&d.id!=='fire-safety'&&Array.isArray(d.questions))];
    else disciplines=[builtInDiscipline()];
  } catch { disciplines=[builtInDiscipline()]; }
  renderDisciplines();
}
function saveDisciplines(){
  localStorage.setItem(STORAGE_KEY,JSON.stringify(disciplines.filter(d=>!d.builtIn)));
}
function showScreen(id){screens.forEach(s=>$(s).classList.toggle('active',s===id));window.scrollTo({top:0,behavior:'smooth'});}
function stopTimer(){if(timerId){clearInterval(timerId);timerId=null;}}
function formatTime(seconds){const m=Math.floor(seconds/60).toString().padStart(2,'0');const s=(seconds%60).toString().padStart(2,'0');return `${m}:${s}`;}
function plural(n,a,b,c){const x=n%100,y=n%10;if(x>=11&&x<=14)return c;if(y===1)return a;if(y>=2&&y<=4)return b;return c;}
function escapeHTML(value){return String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));}
function renderDisciplines(){
  const list=$('subjectsList');list.innerHTML='';
  disciplines.forEach(d=>{
    const card=document.createElement('button');card.type='button';card.className='subject-card';card.dataset.subjectId=d.id;
    card.innerHTML=`<span class="subject-icon">${escapeHTML(d.icon||'📚')}</span><span class="subject-info"><strong>${escapeHTML(d.name)}</strong><small>Экзаменационный тест · <b>${d.questions.length}</b> ${plural(d.questions.length,'вопрос','вопроса','вопросов')}</small><span class="subject-meta"><span>📘 Учебный материал</span><span>•</span><span>Тестирование</span></span></span><span class="subject-arrow">↗</span>`;
    card.addEventListener('click',()=>openDiscipline(d.id));list.append(card);
  });
  $('subjectCount').textContent=`${disciplines.length} ${plural(disciplines.length,'предмет','предмета','предметов')}`;
}
function openDiscipline(id){
  activeDiscipline=disciplines.find(d=>d.id===id);if(!activeDiscipline)return;
  $('settingsSubjectIcon').textContent=activeDiscipline.icon||'📚';
  $('settingsSubjectName').textContent=activeDiscipline.name;
  const allButton=document.querySelector('#questionChoices [data-count="all"]');
  document.querySelectorAll('#questionChoices .choice').forEach(b=>b.classList.toggle('selected',b===allButton));questionCount='all';
  document.querySelectorAll('#questionChoices .choice').forEach(b=>{if(b.dataset.count!=='all')b.disabled=Number(b.dataset.count)>activeDiscipline.questions.length;});
  $('startQuiz').disabled=activeDiscipline.questions.length===0;
  $('startQuiz').textContent=activeDiscipline.questions.length?'Начать тест →':'Нет вопросов для тестирования';
  showScreen('settingsScreen');
}
function shuffleAnswers(answers){const result=answers.map(answer=>({...answer}));for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;}

// Импорт TXT/Word в формате: <q>вопрос, <+a>правильный ответ, <a>неправильный ответ.
function parseMarkedText(raw){
  const normalized=raw.replace(/\r/g,'').replace(/<\/?w:p[^>]*>/gi,'\n');
  const starts=[...normalized.matchAll(/<q>/gi)];const questions=[];
  for(let i=0;i<starts.length;i++){
    const block=normalized.slice(starts[i].index+3,starts[i+1]?.index??normalized.length);
    const lines=block.split('\n').map(x=>x.trim()).filter(Boolean);
    const question=lines.shift()?.trim();if(!question)continue;
    const answers=[];
    lines.forEach(line=>{
      if(line.startsWith('<+a>'))answers.push({text:line.slice(4).trim(),correct:true});
      else if(line.startsWith('<a>'))answers.push({text:line.slice(3).trim(),correct:false});
    });
    if(answers.length>=2&&answers.filter(a=>a.correct).length===1)questions.push({id:questions.length+1,question,answers});
  }
  return questions;
}
function validateQuestions(questions){
  if(!Array.isArray(questions)||!questions.length)throw new Error('В файле не найдены вопросы. Проверь формат документа.');
  const cleaned=questions.map((q,i)=>{
    const question=String(q.question||q.text||'').trim();
    const rawAnswers=q.answers||q.options;
    if(!question||!Array.isArray(rawAnswers)||rawAnswers.length<2)throw new Error(`Вопрос ${i+1}: не хватает текста или вариантов ответа.`);
    const answers=rawAnswers.map(a=>({text:String(a.text??a.label??'').trim(),correct:Boolean(a.correct===true||a.isCorrect===true)}));
    if(answers.some(a=>!a.text)||answers.filter(a=>a.correct).length!==1)throw new Error(`Вопрос ${i+1}: должен быть ровно один правильный ответ.`);
    return {id:i+1,question,answers};
  });
  return cleaned;
}
async function readQuestionFile(file){
  const ext=file.name.split('.').pop().toLowerCase();
  if(ext==='json'){
    const data=JSON.parse(await file.text());
    return validateQuestions(Array.isArray(data)?data:(data.questions||data.questionBank));
  }
  if(ext==='txt')return validateQuestions(parseMarkedText(await file.text()));
  if(ext==='docx'){
    if(!window.JSZip)throw new Error('Не удалось загрузить модуль чтения Word. Проверь подключение к интернету и обнови страницу.');
    const zip=await JSZip.loadAsync(await file.arrayBuffer());
    const xml=await zip.file('word/document.xml')?.async('string');
    if(!xml)throw new Error('В документе Word не найден основной текст.');
    const parsed=new DOMParser().parseFromString(xml,'application/xml');
    const paragraphs=[...parsed.getElementsByTagName('w:p')].map(p=>[...p.getElementsByTagName('w:t')].map(t=>t.textContent).join(''));
    return validateQuestions(parseMarkedText(paragraphs.join('\n')));
  }
  throw new Error('Поддерживаются только файлы .docx, .txt и .json.');
}

$('showAddSubject').addEventListener('click',()=>{$('addSubjectPanel').hidden=false;$('newSubjectName').focus();});
$('closeAddSubject').addEventListener('click',()=>{$('addSubjectPanel').hidden=true;$('fileStatus').textContent='';});
$('questionFile').addEventListener('change',()=>{$('fileStatus').textContent=$('questionFile').files[0]?.name||'';});
$('addSubjectForm').addEventListener('submit',async e=>{
  e.preventDefault();const name=$('newSubjectName').value.trim();const file=$('questionFile').files[0];
  if(!name||!file)return;
  const button=$('createSubjectButton');button.disabled=true;button.textContent='Загружаю и проверяю файл…';$('fileStatus').textContent='Читаю вопросы и проверяю правильные ответы…';
  try{
    const questions=await readQuestionFile(file);
    const discipline={id:`subject-${Date.now()}`,name,icon:$('newSubjectIcon').value.trim()||'📚',questions,builtIn:false};
    disciplines.push(discipline);saveDisciplines();renderDisciplines();
    $('addSubjectForm').reset();$('newSubjectIcon').value='📚';$('addSubjectPanel').hidden=true;$('fileStatus').textContent='';
    openDiscipline(discipline.id);
  }catch(error){$('fileStatus').textContent=error.message||'Не удалось загрузить файл.';$('fileStatus').classList.add('error');}
  finally{button.disabled=false;button.innerHTML='Создать дисциплину <span>＋</span>';}
});

$('brandHome').addEventListener('click',e=>{e.preventDefault();stopTimer();showScreen('homeScreen');});
document.querySelectorAll('[data-go]').forEach(btn=>btn.addEventListener('click',()=>{stopTimer();showScreen(btn.dataset.go);}));
document.querySelectorAll('#questionChoices .choice').forEach(btn=>btn.addEventListener('click',()=>{if(btn.disabled)return;questionCount=btn.dataset.count;document.querySelectorAll('#questionChoices .choice').forEach(b=>b.classList.toggle('selected',b===btn));}));
document.querySelectorAll('#timerChoices .choice').forEach(btn=>btn.addEventListener('click',()=>{secondsPerQuestion=Number(btn.dataset.time);document.querySelectorAll('#timerChoices .choice').forEach(b=>b.classList.toggle('selected',b===btn));}));
function startQuiz(){
  if(!activeDiscipline||!activeDiscipline.questions.length)return;
  const shuffled=[...activeDiscipline.questions].sort(()=>Math.random()-.5);
  quizQuestions=shuffled.slice(0,questionCount==='all'?shuffled.length:Number(questionCount)).map(q=>({...q,answers:shuffleAnswers(q.answers)}));
  currentIndex=0;correct=0;wrong=0;skipped=0;elapsedSeconds=0;startedAt=Date.now();showScreen('quizScreen');renderQuestion();
}
function renderQuestion(){
  stopTimer();answered=false;const q=quizQuestions[currentIndex];
  $('questionNumber').textContent=String(currentIndex+1).padStart(2,'0');$('questionText').textContent=q.question;
  $('progressText').textContent=`Вопрос ${currentIndex+1} из ${quizQuestions.length}`;
  $('progressPercent').textContent=`${Math.round(((currentIndex+1)/quizQuestions.length)*100)}%`;
  $('progressFill').style.width=`${Math.round((currentIndex/quizQuestions.length)*100)}%`;
  $('answeredCount').textContent=`Отвечено: ${correct+wrong+skipped}`;$('feedback').hidden=true;$('feedback').textContent='';$('feedback').className='feedback';$('nextQuestion').disabled=true;
  const list=$('answersList');list.innerHTML='';
  q.answers.forEach((a,i)=>{const btn=document.createElement('button');btn.className='answer-option';const letter=document.createElement('span');letter.className='answer-letter';letter.textContent=letters[i]||String(i+1);const text=document.createElement('span');text.textContent=a.text;btn.append(letter,text);btn.addEventListener('click',()=>chooseAnswer(i,false));list.append(btn);});
  $('timerPill').hidden=secondsPerQuestion===0;
  if(secondsPerQuestion>0){remaining=secondsPerQuestion;$('timerValue').textContent=remaining;timerId=setInterval(()=>{remaining--;$('timerValue').textContent=remaining;if(remaining<=0){stopTimer();chooseAnswer(-1,true);}},1000);}
}
function chooseAnswer(index,timedOut){
  if(answered)return;answered=true;stopTimer();const q=quizQuestions[currentIndex];const buttons=[...$('answersList').children];const rightIndex=q.answers.findIndex(a=>a.correct);
  buttons.forEach((btn,i)=>{btn.disabled=true;if(i===rightIndex)btn.classList.add('correct');if(i===index&&i!==rightIndex)btn.classList.add('incorrect');});
  const feedback=$('feedback');feedback.hidden=false;
  if(index===rightIndex){correct++;feedback.classList.add('good');feedback.textContent='Верно! Отличный ответ.';}
  else if(index===-1){skipped++;feedback.classList.add('bad');feedback.textContent=`Время вышло. Правильный ответ: ${q.answers[rightIndex].text}`;}
  else{wrong++;feedback.classList.add('bad');feedback.textContent=`Не совсем. Правильный ответ: ${q.answers[rightIndex].text}`;}
  $('answeredCount').textContent=`Отвечено: ${correct+wrong+skipped}`;$('nextQuestion').disabled=false;$('nextQuestion').innerHTML=currentIndex===quizQuestions.length-1?'Завершить тест <span>✓</span>':'Следующий вопрос <span>→</span>';
}
function nextQuestion(){if(!answered)return;if(currentIndex<quizQuestions.length-1){currentIndex++;renderQuestion();}else finishQuiz();}
function finishQuiz(){stopTimer();elapsedSeconds=Math.max(0,Math.floor((Date.now()-startedAt)/1000));const total=quizQuestions.length;const percent=Math.round(correct/total*100);$('scorePercent').textContent=percent+'%';$('scoreCircle').style.setProperty('--score',percent+'%');$('correctCount').textContent=correct;$('wrongCount').textContent=wrong;$('skippedCount').textContent=skipped;$('elapsedTime').textContent=formatTime(elapsedSeconds);$('resultTitle').textContent=percent>=85?'Отличная работа!':percent>=60?'Хороший результат!':'Есть куда расти!';$('resultSubtitle').textContent=`Ты ответил на ${total} ${plural(total,'вопрос','вопроса','вопросов')}. Продолжай тренироваться!`;$('resultIcon').textContent=percent>=85?'🏆':percent>=60?'🎯':'📚';showScreen('resultScreen');}
$('startQuiz').addEventListener('click',startQuiz);$('nextQuestion').addEventListener('click',nextQuestion);$('retryQuiz').addEventListener('click',startQuiz);$('exitQuiz').addEventListener('click',()=>{stopTimer();showScreen('settingsScreen');});
loadDisciplines();

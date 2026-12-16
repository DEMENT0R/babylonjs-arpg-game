// Разлом — точка входа. Реализация подключается по мере сборки модулей.
const boot = document.getElementById('renderCanvas');
if (!boot) throw new Error('renderCanvas not found');

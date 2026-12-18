\[
\boxed{\int_{-\infty}^{+\infty} e^{-x^2}\,dx = \sqrt{\pi}}
\]

\[
\boxed{
\begin{aligned}
&\int_{-\infty}^{+\infty}
x^{2n} e^{-\alpha x^2}
\cos(\beta x)\,\mathrm{d}x \\[6pt]
&\quad =
\frac{(-1)^n\sqrt{\pi}}
{2^{2n}\alpha^{n+\frac12}}
\exp\left(-\frac{\beta^2}{4\alpha}\right)
H_{2n}\left(\frac{\beta}{2\sqrt{\alpha}}\right) \\[6pt]
&\quad =
\sqrt{\frac{\pi}{\alpha}}\,
e^{-\frac{\beta^2}{4\alpha}}
\sum_{k=0}^{n}
\frac{(-1)^{n+k}(2n)!\,\beta^{2n-2k}}
{k!(2n-2k)!\,2^{2n}\alpha^{2n-k}}
\end{aligned}
}
\]

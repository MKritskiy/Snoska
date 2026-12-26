%define dict_name	ushakov

Name:			stardict-%{dict_name}-rus-rus
Version:		2.4.2
Release:		%mkrel 8
Summary:		Russian Ushakov's Dictionary
License:		GPLv2+
URL:			http://xdxf.revdanica.com
Group:			Text tools
Source0:		%{dict_name}.dict.dz
Source1:		%{dict_name}.idx
Source2:		%{dict_name}.ifo
BuildArch:		noarch
Requires:		stardict

%description
Russian Ushakov's Dictionary in stardict format

%prep
#nothing

%build
#nothing

%install
install -p -m644 -D %{SOURCE0} %{buildroot}%{_datadir}/stardict/dic/%{dict_name}.dict.dz
install -p -m644 -D %{SOURCE1} %{buildroot}%{_datadir}/stardict/dic/%{dict_name}.idx
install -p -m644 -D %{SOURCE2} %{buildroot}%{_datadir}/stardict/dic/%{dict_name}.ifo

%files
%{_datadir}/stardict/dic/%{dict_name}*



%changelog
* Thu Jun 26 2025 umeabot <umeabot> 2.4.2-8.mga10
+ Revision: 2202280
- Mageia 10 Mass Rebuild

* Sun Mar 20 2022 umeabot <umeabot> 2.4.2-7.mga9
+ Revision: 1807606
- Mageia 9 Mass Rebuild

* Wed Feb 12 2020 umeabot <umeabot> 2.4.2-6.mga8
+ Revision: 1501048
- Mageia 8 Mass Rebuild

* Wed Sep 19 2018 umeabot <umeabot> 2.4.2-5.mga7
+ Revision: 1276325
- Mageia 7 Mass Rebuild

* Thu Feb 04 2016 umeabot <umeabot> 2.4.2-4.mga6
+ Revision: 936227
- Mageia 6 Mass Rebuild

* Wed Oct 15 2014 umeabot <umeabot> 2.4.2-3.mga5
+ Revision: 747698
- Second Mageia 5 Mass Rebuild

* Tue Sep 16 2014 umeabot <umeabot> 2.4.2-2.mga5
+ Revision: 689518
- Mageia 5 Mass Rebuild

* Mon Apr 07 2014 alexl <alexl> 2.4.2-1.mga5
+ Revision: 612734
- imported package stardict-ushakov-rus-rus


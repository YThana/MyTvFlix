# R8 rules for the release build. kotlinx.serialization, OkHttp, Coil and Media3 ship their own
# consumer rules, so nothing is needed here yet. Add a -keep rule if a release build ever fails
# at run time where the debug build works.
